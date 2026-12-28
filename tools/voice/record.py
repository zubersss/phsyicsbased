"""Records the village: one mp3 per person with all their lines end to end, and an index of where each one starts.

  python record.py lines.json MODEL_DIR OUT_DIR [id ...]

MODEL_DIR holds kokoro-v1.0.onnx and voices-v1.0.bin (kokoro-onnx, Apache 2.0). Needs ffmpeg. The game runs from
the recordings; this is only needed when lines.js changes. Lines already recorded are kept; --again records them anew."""
import json, os, subprocess, sys, hashlib
import numpy as np
from kokoro_onnx import Kokoro

# who: (voices and their share, speed, semitones up)
CAST = {
 'baker': ('bf_emma', 1.02, 0), 'smith': ('bm_george', .92, -2.5), 'farmer': ('af_bella+bf_isabella', 1.0, 0), 'farmhand': ('am_puck', 1.0, 1), 'woodcutter': ('am_onyx', .95, -1),
 'carpenter': ('bf_isabella', 1.08, 0), 'fisher': ('am_eric+bm_lewis', .9, 0), 'shepherd': ('af_sky', 1.02, 0), 'painter': ('bm_fable', 1.02, 0), 'lamplighter': ('af_nicole+bf_lily', 1.05, 0),
 'courier': ('am_echo', 1.16, .5), 'miller': ('bm_lewis', .98, -1), 'weaver': ('bf_alice', .98, 0), 'cook': ('af_kore', 1.04, -1), 'bard': ('bm_daniel', 1.04, 1), 'elder': ('bm_george+am_santa', .84, -1),
 'pip': ('af_jessica', .95, 3.4), 'otto': ('af_nova+bf_lily', .92, 3.9), 'nell': ('bf_lily', .95, 3.2), 'ranger': ('af_sarah', 1.0, -1), 'astro': ('bf_emma+af_nicole', .95, 1), 'miner': ('am_fenrir', .96, -1.5),
 'dora': ('af_aoede', 1.06, 0), 'hettie': ('af_river+bf_emma', 1.06, -1), 'quill': ('bm_lewis+bm_daniel', .92, 0), 'bea': ('af_heart', .98, 0), 'sefton': ('am_michael', .95, 0), 'agnes': ('bf_isabella+bf_alice', .82, -1.5),
 'rhys': ('am_onyx+bm_george', .92, -2), 'juno': ('af_nova', 1.06, 0), 'wim': ('bm_fable+am_eric', .96, -1), 'omar': ('am_liam', 1.04, -1), 'tilda': ('af_aoede+af_jessica', .94, 3.6), 'kit': ('af_sky+af_nova', .97, 3.1),
 'fern': ('af_alloy', .98, .5), 'aldo': ('am_santa+am_fenrir', .88, 0), 'maren': ('af_kore+af_heart', 1.0, 0), 'ivo': ('am_michael+bm_lewis', .86, -1), 'osric': ('bm_daniel+am_onyx', .88, -2), 'yara': ('af_bella+af_river', .88, -1),
 'tamsin': ('af_sarah+af_alloy', 1.03, 0), 'karim': ('am_adam', .98, 0), 'leila': ('af_heart+af_bella', 1.0, .5), 'corin': ('am_puck+bm_fable', 1.0, .5), 'anselm': ('am_adam+bm_george', .86, -1.5), 'vesna': ('af_nicole+af_kore', .96, -1.5),
 'linnea': ('bf_alice+bf_lily', 1.05, 1), 'jun': ('am_liam+am_puck', 1.0, 0), 'moss': ('am_echo+am_michael', .94, -1), 'dilly': ('af_jessica+bf_lily', .96, 3.5), 'hob': ('am_fenrir+bm_daniel', .95, -2), 'botanist': ('af_river', 1.0, .5),
}
LOUD = ('!',)

def main():
    src, model, out, only = sys.argv[1], sys.argv[2], sys.argv[3], [x for x in sys.argv[4:] if x[0] != '-']
    K = Kokoro(os.path.join(model, 'kokoro-v1.0.onnx'), os.path.join(model, 'voices-v1.0.bin')); D = json.load(open(src)); by = {}
    for a, t in D['lines']: by.setdefault(a, []).append(t)
    for a, lines in by.items():
        if only and a not in only: continue
        names, speed, up = CAST[a]; ns = names.split('+'); style = sum(K.get_voice_style(n) for n in ns) / len(ns); lang = 'en-gb' if ns[0][0] == 'b' else 'en-us'; k = 2 ** (up / 12)
        blob, index = b'', {}; mp, ip = os.path.join(out, a + '.mp3'), os.path.join(out, a + '.json'); old, had = (open(mp, 'rb').read(), json.load(open(ip))) if os.path.exists(ip) and '--again' not in sys.argv else (b'', {})
        for t in lines:
            if t in had: o, n, d = had[t]; index[t] = [len(blob), n, d]; blob += old[o:o + n]; continue
            shout = t.endswith('!'); wav, sr = K.create(t, voice=style, speed=min(1.9, speed * (1.1 if shout else 1) / k), lang=lang)
            w = np.asarray(wav, np.float32); on = np.nonzero(np.abs(w) > .012)[0]
            if len(on) == 0: print('silent', a, t, flush=True); continue
            w = w[max(0, on[0] - 480):on[-1] + 1900]; rms = np.sqrt(np.mean(w[np.abs(w) > .02] ** 2)); w = np.tanh(w * (.17 if shout else .125) / rms) * .95
            mp3 = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(int(sr * k)), '-ac', '1', '-i', '-', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '24k', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', '-'], input=w.tobytes(), capture_output=True, check=True).stdout
            index[t] = [len(blob), len(mp3), round(len(w) / sr / k, 2)]; blob += mp3
        open(mp, 'wb').write(blob); json.dump(index, open(ip, 'w'), ensure_ascii=False, separators=(',', ':')); print(a, len(index), len(blob) // 1024, 'KB', round(sum(v[2] for v in index.values())), 's', flush=True)

main()
