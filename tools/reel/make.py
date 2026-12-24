#!/usr/bin/env python3
"""Build a vertical Qur'an reel (1080x1920) from a spec file.

Usage:  python3 -I make.py spec.json OUT_DIR

spec.json:
{
  "slug": "zumar-53",
  "title": "Zumar surasi · 53-oyat",
  "reciter": "Yosir ad-Dusariy",
  "audio": ["https://everyayah.com/data/Yasser_Ad-Dussary_128kbps/039053.mp3"],
  "phrases": [ {"ar": "...", "uz": "...", "tags": ["storm"]}, ... ],
  "times": [8.6, 13.9, 19.3]      # optional: phrase boundaries in the audio (seconds); auto-detected from pauses if omitted
  "clips": ["identifier", ...]     # optional: one clip id per phrase from clips.json; picked by tags if omitted
  "scenes": "auto"                 # 3D scenes (default for daily reels): "auto" picks one per phrase from its tags via SCENE_TAGS
                                   # in scene3d/scenes.js, or give a list of names, e.g. ["lutf", "rizq", "qudrat"]; replaces clips
}
Footage: public-domain NPS videos on archive.org listed in clips.json (no people).
Writes OUT_DIR/<slug>.mp4 and OUT_DIR/<slug>_frames.jpg (one frame per phrase, for checking).
"""
import json, os, random, re, subprocess, sys, urllib.parse, urllib.request, zlib
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 16000
LEAD, TAIL, XF = 0.4, 0.9, 0.6


def sh(cmd, **kw):
    return subprocess.run(cmd, check=True, **kw)


def fetch(url, path):
    if not os.path.exists(path):
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=120) as r, open(path, 'wb') as f:
            f.write(r.read())
    return path


def pcm(path):
    out = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(out, np.float32)


def pauses(a):
    """quiet stretches (relative to the recording's own loudness), as (start, end) in seconds"""
    h = SR // 100
    n = len(a) // h
    e = np.sqrt((a[:n * h].reshape(n, h) ** 2).mean(1)) + 1e-9
    db = 20 * np.log10(e / np.percentile(e, 95))
    out = []
    for thr in (-30, -24, -20, -16):
        q = db < thr
        out = []
        i = 0
        while i < n:
            if q[i]:
                j = i
                while j < n and q[j]:
                    j += 1
                if j - i >= 25 and i > 50 and j < n - 30:
                    out.append((i / 100, j / 100))
                i = j
            else:
                i += 1
        if len(out) >= 3:
            break
    return out


def choose_bounds(ps, phrases, dur):
    """pick len(phrases)-1 pauses that best match where each phrase should end (by Arabic text length)"""
    k = len(phrases) - 1
    if k <= 0:
        return []
    w = np.array([len(p['ar'].replace(' ', '')) for p in phrases], float)
    exp = np.cumsum(w)[:-1] / w.sum() * dur
    if len(ps) < k:
        raise SystemExit(f'only {len(ps)} pauses found for {k} boundaries; pass "times" in the spec. pauses={ps}')
    mids = [(s + e) / 2 for s, e in ps]
    # DP: assign boundary j to pause i (increasing), minimise squared distance to expectation
    INF = 1e18
    m = len(mids)
    D = np.full((k + 1, m + 1), INF)
    B = np.zeros((k + 1, m + 1), int)
    D[0, :] = 0
    for j in range(1, k + 1):
        for i in range(j, m + 1):
            best = D[j, i - 1]
            B[j, i] = B[j, i - 1]
            c = D[j - 1, i - 1] + (mids[i - 1] - exp[j - 1]) ** 2
            if c < best:
                best = c
                B[j, i] = i
            D[j, i] = best
    sel = []
    i = m
    for j in range(k, 0, -1):
        while B[j, i] != i:
            i -= 1
        sel.append(i - 1)
        i -= 1
    sel.reverse()
    return [ps[s][1] - 0.12 for s in sel]  # just before the next phrase begins


def render_overlays(spec, out):
    html = os.path.join(out, 'ov.html')
    open(html, 'w').write(OV_HTML.replace('__FONT__', 'file://' + os.path.join(HERE, 'aq.woff2')))
    states = [('base', {'g': 1, 'top': spec['title'], 'bot': f"Qori: <b>{spec['reciter']}</b>"})]
    for i, p in enumerate(spec['phrases']):
        n = len(p['ar'])
        size = 88 if n <= 34 else 78 if n <= 52 else 68 if n <= 72 else 58
        states.append((f'p{i}', {'ar': p['ar'], 'uz': p['uz'], 'fs': size}))
    js = os.path.join(out, 'ov.js')
    open(js, 'w').write(OV_JS % (json.dumps('file://' + html), json.dumps(states), json.dumps(out)))
    sh(['node', js])


def pick_clips(spec, lib, used):
    picks = []
    recent = set(used[-40:])
    for i, p in enumerate(spec['phrases']):
        if spec.get('clips'):
            c = next(x for x in lib if x['id'] == spec['clips'][i])
        else:
            tags = set(p.get('tags') or [])
            cand = [x for x in lib if tags & set(x['tags']) and x['id'] not in recent and x['id'] not in [y['id'] for y in picks]]
            if not cand:
                cand = [x for x in lib if x['id'] not in [y['id'] for y in picks]]
            c = random.choice(cand)
        picks.append(c)
    return picks


def scene_tags():
    """scene name -> mood tags, read from SCENE_TAGS at the bottom of scene3d/scenes.js"""
    src = open(os.path.join(HERE, 'scene3d', 'scenes.js')).read()
    block = src[src.index('export const SCENE_TAGS'):]
    return {m.group(1): re.findall(r"'([a-z]+)'", m.group(2)) for m in re.finditer(r"^\s*([a-z]+):\s*\[([^\]]*)\]", block, re.M)}


def auto_scenes(phrases):
    """pick one 3D scene per phrase: best match for its tags (first tag weighs most), no scene twice in a row"""
    tags = scene_tags()
    out = []
    for p in phrases:
        pt = p.get('tags') or []
        score = {n: sum((len(pt) - i) * 2 for i, t in enumerate(pt) if t in ts) - (1 if n in out else 0) - (9 if out and out[-1] == n else 0)
                 for n, ts in tags.items()}
        best = max(score, key=lambda n: (score[n], -list(tags).index(n)))
        out.append(best if score[best] > 0 else 'lutf')
    return out


def main():
    spec = json.load(open(sys.argv[1]))
    out = os.path.abspath(sys.argv[2])
    os.makedirs(out, exist_ok=True)
    cache = os.path.join(out, 'cache')
    os.makedirs(cache, exist_ok=True)
    lib = json.load(open(os.path.join(HERE, 'clips.json')))
    used_path = os.path.join(HERE, 'used_clips.json')
    used = json.load(open(used_path)) if os.path.exists(used_path) else []

    # audio: join the ayah files
    parts = [fetch(u, os.path.join(cache, f'a{i}.mp3')) for i, u in enumerate(spec['audio'])]
    lst = os.path.join(cache, 'a.txt')
    open(lst, 'w').write(''.join(f"file '{p}'\n" for p in parts))
    audio = os.path.join(out, 'audio.wav')
    sh(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-ac', '2', '-ar', '44100', audio])
    a = pcm(audio)
    adur = len(a) / SR
    ps = pauses(a)
    bounds = spec.get('times') or choose_bounds(ps, spec['phrases'], adur)
    print('audio', round(adur, 2), 's  pauses', [(round(s, 2), round(e, 2)) for s, e in ps])
    print('phrase boundaries (audio s):', [round(b, 2) for b in bounds])
    total = LEAD + adur + TAIL
    # video-time windows of each phrase
    edges = [0.0] + [LEAD + b for b in bounds] + [total]

    n = len(spec['phrases'])
    segs = [edges[i + 1] - edges[i] + (XF / 2 if i < n - 1 else 0) + (XF / 2 if i > 0 else 0) for i in range(n)]
    scenes = spec.get('scenes')
    if scenes == 'auto':
        scenes = auto_scenes(spec['phrases'])
    if scenes:
        print('3D scenes:', scenes)  # procedural 3D scenes, rendered to exactly each phrase's length
        clips, srcs = [], []
        for i, name in enumerate(scenes):
            f = os.path.join(cache, f's{i}_{name}.mp4')
            sh(['node', os.path.join(HERE, 'scene3d', 'render3d.js'), name, f'{segs[i] + 0.1:.2f}', f, str(spec.get('seed', zlib.crc32(spec['slug'].encode()) % 997) + i)])
            clips.append({'id': '3d:' + name, 'title': '3D ' + name}); srcs.append(f)
    else:
        clips = pick_clips(spec, lib, used)
        srcs = []
        for c in clips:
            url = 'https://archive.org/download/' + c['id'] + '/' + urllib.parse.quote(c['file'])
            srcs.append(fetch(url, os.path.join(cache, c['id'] + '.mp4')))
    render_overlays(spec, out)

    inputs, filt = [], []
    for i in range(n):
        seg = segs[i]
        if scenes:
            inputs += ['-i', srcs[i]]
            filt.append(f"[{i}:v]fps=30,trim=duration={seg:.2f},setpts=PTS-STARTPTS,format=yuv420p[v{i}]")
            continue
        c = clips[i]
        lo, hi = c['len'] * 0.15, max(c['len'] * 0.15, c['len'] * 0.85 - seg)
        start = random.uniform(lo, hi) if hi > lo else lo
        rate = 1.0 if c['len'] * 0.7 >= seg else max(0.35, c['len'] * 0.7 / seg)  # slow down short clips
        inputs += ['-i', srcs[i]]
        pan = random.choice([-9, -6, 6, 9])
        filt.append(f"[{i}:v]trim=start={start:.2f},setpts=(PTS-STARTPTS)/{rate:.3f},fps=30,trim=duration={seg:.2f},setpts=PTS-STARTPTS,"
                    f"scale=-2:2112,crop=1080:1920:'(iw-1080)/2+({pan})*t':'(ih-1920)/2',eq=brightness=-0.03:saturation=1.08:contrast=1.04,format=yuv420p[v{i}]")
    cur = 'v0'
    for i in range(1, n):
        filt.append(f"[{cur}][v{i}]xfade=transition=fade:duration={XF}:offset={edges[i] - XF / 2:.2f}[x{i}]")
        cur = f'x{i}'
    filt.append(f"[{cur}]vignette=PI/5,trim=duration={total:.2f}[bg]")
    k = n
    ov = ['base'] + [f'p{i}' for i in range(n)]
    for j, name in enumerate(ov):
        inputs += ['-loop', '1', '-t', f'{total:.2f}', '-i', os.path.join(out, name + '.png')]
        if j == 0:
            st, en = 0, total - 0.7
        else:
            st, en = edges[j - 1] + 0.15 + (LEAD if j == 1 else 0), edges[j] - 0.45 if j < n else total - 0.7
        filt.append(f"[{k + j}:v]format=rgba,fade=in:st={st:.2f}:d=0.5:alpha=1,fade=out:st={en:.2f}:d=0.45:alpha=1[o{j}]")
    last = 'bg'
    for j in range(len(ov)):
        filt.append(f"[{last}][o{j}]overlay[c{j}]")
        last = f'c{j}'
    filt.append(f"[{last}]fade=out:st={total - 0.6:.2f}:d=0.6[vout]")
    ai = k + len(ov)
    inputs += ['-i', audio]
    ms = int(LEAD * 1000)
    filt.append(f"[{ai}:a]adelay={ms}|{ms},afade=in:st=0:d=0.3,afade=out:st={total - 0.8:.2f}:d=0.8,apad,atrim=duration={total:.2f}[aout]")
    mp4 = os.path.join(out, spec['slug'] + '.mp4')
    sh(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(filt), '-map', '[vout]', '-map', '[aout]',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-movflags', '+faststart', mp4])
    # one frame from the middle of each phrase, side by side, for checking
    from PIL import Image
    tiles = []
    for i in range(n):
        t = (edges[i] + edges[i + 1]) / 2
        f = os.path.join(cache, f'f{i}.jpg')
        sh(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t:.2f}', '-i', mp4, '-frames:v', '1', '-vf', 'scale=300:-2', f])
        tiles.append(Image.open(f))
    sheet = Image.new('RGB', (300 * n, tiles[0].height))
    for i, t in enumerate(tiles):
        sheet.paste(t, (300 * i, 0))
    sheet.save(os.path.join(out, spec['slug'] + '_frames.jpg'))
    if not scenes:
        json.dump((used + [c['id'] for c in clips])[-200:], open(used_path, 'w'))
    print('clips:', [c['title'] for c in clips])
    print('OK', mp4, round(total, 1), 's')


OV_HTML = r'''<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:AQ;src:url(__FONT__)}
html,body{margin:0;width:1080px;height:1920px;background:transparent;overflow:hidden}
.g{position:absolute;inset:0;background:linear-gradient(to bottom,rgba(6,10,22,.55) 0%,rgba(6,10,22,0) 22%,rgba(6,10,22,0) 38%,rgba(6,10,22,.62) 62%,rgba(6,10,22,.78) 100%)}
.top{position:absolute;top:150px;left:0;right:0;text-align:center;font:600 30px Inter;letter-spacing:.32em;color:#E8D4A0;text-transform:uppercase}
.top i{display:block;width:70px;height:2px;background:#E8D4A0;margin:22px auto 0;opacity:.8}
.box{position:absolute;left:70px;right:70px;top:960px;text-align:center}
.ar{font-family:AQ;line-height:1.75;color:#fff;direction:rtl;text-shadow:0 4px 30px rgba(0,0,0,.55)}
.uz{margin-top:30px;font:500 46px/1.42 Inter;color:#F4ECD6;text-shadow:0 3px 18px rgba(0,0,0,.6)}
.bot{position:absolute;bottom:170px;left:0;right:0;text-align:center;font:500 30px Inter;color:rgba(255,255,255,.78);letter-spacing:.04em}
.bot b{color:#E8D4A0;font-weight:600}
</style></head><body><div id="r"></div><script>
function show(o){document.getElementById('r').innerHTML=(o.g?'<div class="g"></div>':'')+(o.top?`<div class="top">${o.top}<i></i></div>`:'')+(o.ar||o.uz?`<div class="box">${o.ar?`<div class="ar" style="font-size:${o.fs}px">${o.ar}</div>`:''}${o.uz?`<div class="uz" style="font-size:${o.uz.length>90?40:46}px">${o.uz}</div>`:''}</div>`:'')+(o.bot?`<div class="bot">${o.bot}</div>`:'');}
</script></body></html>'''

OV_JS = r'''const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1080,height:1920}});
await p.goto(%s);await p.evaluate(()=>document.fonts.load('80px AQ','قل'));await p.waitForTimeout(400);
const S=%s,OUT=%s;
for(const [n,o] of S){await p.evaluate(o=>show(o),o);await p.waitForTimeout(120);await p.screenshot({path:OUT+'/'+n+'.png',omitBackground:true})}
await b.close()})();'''

if __name__ == '__main__':
    main()
