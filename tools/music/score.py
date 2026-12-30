"""The score. Six pieces and three short calls, written out note by note here and played by FluidSynth on the
FluidR3 GM sound font (Frank Wen, MIT licence):   python3 tools/music/score.py [name ...]   ->  assets/music/*.mp3
Needs: fluidsynth, fluid-soundfont-gm, ffmpeg, and the Python packages mido, numpy and scipy."""
import os, random, re, subprocess, sys, tempfile
import mido, numpy as np
from scipy.io import wavfile

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '../../assets/music'); SF = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
PC = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)
def n(s): m = re.fullmatch(r'([A-G])([#b]?)(-?\d)', s); return PC[m[1]] + {'#': 1, 'b': -1, '': 0}[m[2]] + 12 * (int(m[3]) + 1)
INS = dict(strings=48, slow=49, violin=40, viola=41, cello=42, bass=43, trem=44, pizz=45, harp=46, timp=47, choir=52, trombone=57, tuba=58, horn=60, brass=61, oboe=68, cor=69, bassoon=70, clarinet=71, flute=73, recorder=74, celesta=8, glock=9, marimba=12, dulcimer=15, guitar=24, taiko=116, tom=117, halo=94)

class Piece:
    """Parts with their notes in beats. Everything is played a little late, early, loud or soft, as people do."""
    def __init__(s, bpm, beats=4, seed=1): s.bpm, s.beats, s.parts, s.r = bpm, beats, {}, random.Random(seed); s.end = 0
    def part(s, name, ins, pan=64, vol=100, room=60): s.parts[name] = dict(ins=INS[ins], pan=pan, vol=vol, room=room, ev=[], cc=[]); return s
    def note(s, p, t, d, key, v, loose=0.012):
        g = lambda k: s.r.gauss(0, k); t = max(0, t + g(loose) * s.bpm / 60); s.parts[p]['ev'].append((t, d, key if isinstance(key, int) else n(key), int(max(8, min(122, v + g(3)))))); s.end = max(s.end, t + d)
    def line(s, p, bar, text, v=70, legato=1.04, up=0, shape=8):
        """`A4:1.5 B4:.5 -:1`: a tune, leaning into the middle of each bar."""
        t = bar * s.beats
        for w in text.replace('|', ' ').split():
            k, d = w.split(':'); d = float(d)
            if k != '-': x = (t % s.beats) / s.beats; s.note(p, t, d * legato, n(k) + up, v + shape * np.sin(np.pi * x) + (4 if d >= 1.5 else 0))
            t += d
        return t / s.beats
    def swell(s, p, t0, t1, a, b):
        """Loudness from a to b (0..127) between two beats."""
        k = max(2, int((t1 - t0) * 6))
        for i in range(k + 1): x = i / k; s.parts[p]['cc'].append((t0 + (t1 - t0) * x, 11, int(a + (b - a) * (x * x * (3 - 2 * x)))))
    def chords(s, p, bar, seq, v=52, bars=1, gap=.98):
        for i, c in enumerate(seq):
            for k in c.split(): s.note(p, (bar + i * bars) * s.beats, s.beats * bars * gap, k, v)
    def breathe(s, p, bar, count, lo=70, hi=104, each=2):
        for i in range(0, count, each): t = (bar + i) * s.beats; h = s.beats * each / 2; s.swell(p, t, t + h, lo, hi); s.swell(p, t + h, t + 2 * h, hi, lo)
    def roll(s, p, bar, seq, pat, step=.5, v=56, ring=2.4):
        """A chord taken apart: pat are places in the chord."""
        for i, c in enumerate(seq):
            c = c.split()
            for j, q in enumerate(pat):
                if q is not None and j * step < s.beats: s.note(p, (bar + i) * s.beats + j * step, min(ring, s.beats - j * step + (.25 if i + 1 < len(seq) and seq[i + 1].split()[0] != c[0] else 2)), c[q % len(c)], v + (6 if j == 0 else 0) - (4 if j % 2 else 0), .010)
    def render(s, name, gain=.55, tail=4.5, loop=False, lufs=-19, kbps=112):
        mid = mido.MidiFile(ticks_per_beat=480); T = mido.MidiTrack(); mid.tracks.append(T); T.append(mido.MetaMessage('set_tempo', tempo=mido.bpm2tempo(s.bpm)))
        ch = [c for c in range(64) if c % 16 != 9]
        for i, (k, p) in enumerate(s.parts.items()):
            tr = mido.MidiTrack(); mid.tracks.append(tr); c = ch[i]; assert i < 15, 'too many parts'
            ev = [(0, 0, mido.Message('program_change', channel=c, program=p['ins'])), (0, 0, mido.Message('control_change', channel=c, control=7, value=p['vol'])), (0, 0, mido.Message('control_change', channel=c, control=10, value=p['pan'])), (0, 0, mido.Message('control_change', channel=c, control=91, value=p['room'])), (0, 0, mido.Message('control_change', channel=c, control=93, value=18))]
            for t, num, v in p['cc']: ev.append((t, 1, mido.Message('control_change', channel=c, control=num, value=max(0, min(127, v)))))
            for t, d, key, v in p['ev']: ev.append((t, 3, mido.Message('note_on', channel=c, note=key, velocity=v))); ev.append((t + d, 2, mido.Message('note_off', channel=c, note=key, velocity=40)))
            ev.sort(key=lambda e: (round(e[0] * 480), e[1])); last = 0
            for t, _, m in ev: q = round(t * 480); m.time = max(0, q - last); last = max(last, q); tr.append(m)
        with tempfile.TemporaryDirectory() as d:
            mid.save(d + '/a.mid'); subprocess.run(['fluidsynth', '-ni', '-q', '-r', '44100', '-g', str(gain), '-o', 'synth.reverb.active=1', '-o', 'synth.reverb.room-size=.82', '-o', 'synth.reverb.width=60', '-o', 'synth.reverb.damp=.28', '-o', 'synth.reverb.level=.62', '-o', 'synth.chorus.active=1', '-o', 'synth.chorus.level=.6', '-O', 's16', '-F', d + '/a.wav', SF, d + '/a.mid'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            r, w = wavfile.read(d + '/a.wav'); w = w.astype(np.float32) / 32768; L = int((s.end * 60 / s.bpm + tail) * r); w = w[:L] if len(w) > L else np.pad(w, ((0, L - len(w)), (0, 0)))
            if loop: B = int(loop * s.beats * 60 / s.bpm * r); t = w[B:]; w = w[:B].copy(); w[:len(t)] += t[:B]  # what still rings at the end rings on over the beginning
            else: k = int(tail * .8 * r); w[-k:] *= np.linspace(1, 0, k)[:, None] ** 1.5
            wavfile.write(d + '/b.wav', r, w); m = subprocess.run(['ffmpeg', '-hide_banner', '-i', d + '/b.wav', '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True).stderr; I = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', m)[-1]); g = 10 ** ((lufs - I) / 20); pk = np.abs(w).max() * g; w = np.tanh(w * g / .89) * .89 if pk > .89 else w * g
            wavfile.write(d + '/b.wav', r, (w * 32767).astype(np.int16)); os.makedirs(OUT, exist_ok=True); f = f'{OUT}/{name}.mp3'; subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', d + '/b.wav', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', f], check=True); print(f'{name}: {len(w) / r:.1f} s, peak {pk:.2f}, was {I} LUFS, {os.path.getsize(f) // 1024} KB')

# ---------------------------------------------------------------------------------------------------------------
# The tune of the valley. Everything else is made of its first bar: a step up, a leap, and rest.
THEME = 'A4:1.5 B4:.5 D5:2 | C#5:1 B4:.5 A4:.5 E4:2 | D5:1.5 E5:.5 F#5:2 | E5:1 D5:1 B4:2 | A4:1.5 B4:.5 D5:1 F#5:1 | G5:1.5 F#5:.5 E5:1 D5:1 | E5:3 G5:1 | E5:2 C#5:2'
TURN = 'F#5:1.5 E5:.5 D5:2 | E5:1 C#5:1 A4:2 | D5:1.5 C#5:.5 B4:1 F#4:1 | G4:1 B4:1 D5:2 | B4:1 D5:1 G5:2 | F#5:1.5 E5:.5 D5:1 A4:1 | B4:2 D5:1 E5:1 | E5:2 C#5:2'
H1 = ['D3 A3 D4 F#4', 'C#3 A3 C#4 E4', 'B2 F#3 B3 D4', 'G2 D3 G3 B3', 'F#2 D3 F#3 A3', 'G2 D3 G3 B3', 'E2 B2 E3 G3', 'A2 E3 A3 C#4']
H2 = ['D3 A3 D4 F#4', 'A2 E3 A3 C#4', 'B2 F#3 B3 D4', 'G2 D3 G3 B3', 'E2 B2 G3 B3', 'D3 A3 D4 F#4', 'G2 D3 G3 B3', 'A2 E3 A3 C#4']
low = lambda H, o=0: [f'{c.split()[0]}' for c in H]

def valley():
    p = Piece(74, seed=3).part('harp', 'harp', 40, 96, 74).part('str', 'slow', 60, 88, 78).part('vla', 'viola', 78, 70, 70).part('cel', 'cello', 86, 92, 66).part('fl', 'flute', 54, 96, 70).part('vn', 'violin', 44, 78, 78).part('hn', 'horn', 90, 84, 80).part('gl', 'glock', 34, 52, 84).part('bs', 'bass', 72, 84, 50)
    up = [0, 1, 2, 3, 2, 1, 2, 3]; I = ['D3 A3 D4 F#4', 'G2 D3 A3 B3', 'D3 A3 D4 F#4', 'G2 D3 A3 B3']
    p.roll('harp', 0, I, up, .5, 50); p.chords('str', 2, I[2:], 34); p.swell('str', 0, 8, 30, 40); p.swell('str', 8, 16, 40, 84)
    b = 4; p.roll('harp', b, H1 + H2, up, .5, 52); p.chords('str', b, H1 + H2, 42); p.breathe('str', b, 16, 62, 92); p.line('fl', b, THEME, 72); p.line('fl', b + 8, TURN, 74); p.chords('bs', b + 8, low(H2), 50); p.line('hn', b + 12, 'D4:4 | A3:4 | B3:2 D4:2 | C#4:4', 48)
    b = 20; p.roll('harp', b, H1 + H2, [0, 2, 1, 3, 2, 3, 1, 2], .5, 54); p.chords('str', b, H1 + H2, 54); p.breathe('str', b, 16, 78, 112); p.line('vn', b, THEME, 70, up=0); p.line('vn', b + 8, TURN, 76); p.line('vla', b, THEME, 50, up=-12); p.chords('bs', b, low(H1 + H2), 56)
    p.line('cel', b, 'F#3:2 A3:2 | E3:2 G3:2 | D3:2 F#3:2 | D3:4 | D3:2 A3:2 | B3:2 D4:2 | G3:4 | A3:2 G3:2 | F#3:2 A3:2 | E3:4 | D3:2 F#3:2 | B3:4 | G3:2 B3:2 | A3:4 | D3:2 G3:2 | E3:4', 60); p.line('hn', b + 4, 'F#4:3 A3:1 | B3:4 | -:4 | A3:2 C#4:2 | D4:4 | C#4:4 | B3:4 | D4:4 | G4:3 F#4:1 | F#4:4 | D4:4 | E4:4', 52); p.line('fl', b + 8, 'A5:4 | -:4 | F#5:4 | -:2 G5:2 | -:4 | A5:3 F#5:1 | -:4 | -:4', 52)
    for i, k in enumerate(['A5', 'E5', 'F#5', 'D5', 'A5', 'B5', 'G5', 'E5']): p.note('gl', (b + i * 2) * 4 + 2, 2, k, 40)
    b = 36; M = ['B2 F#3 B3 D4', 'G2 D3 G3 B3', 'D3 A3 D4 F#4', 'A2 E3 A3 C#4', 'B2 F#3 B3 D4', 'G2 D3 G3 B3', 'E2 B2 G3 B3', 'A2 E3 A3 D4']; p.roll('harp', b, M, [0, 1, 2, 3, None, 2, 1, None], .5, 46); p.chords('str', b, M, 38); p.breathe('str', b, 8, 48, 78); p.line('cel', b, 'F#3:3 D3:1 | B3:3 A3:1 | A3:2 F#3:2 | E3:4 | D4:3 C#4:1 | B3:2 D4:2 | B3:3 G3:1 | A3:4', 72); p.line('fl', b + 4, 'F#5:4 | D5:2 B4:2 | G4:2 B4:2 | A4:4', 50)
    b = 44; p.roll('harp', b, ['D3 A3 D4 F#4', 'G2 D3 A3 B3', 'D3 A3 D4 F#4'], up, .5, 44); p.line('fl', b, 'A4:1.5 B4:.5 D5:2 | -:4 | A4:1.5 B4:.5 D5:5', 54); p.chords('str', b, ['D3 A3 D4 F#4', 'G2 D3 A3 B3', 'D2 A2 D3 F#3 A3'], 38); p.swell('str', b * 4, (b + 3) * 4, 76, 40); p.note('harp', 188, 6, 'D2', 50); p.note('harp', 188, 6, 'D5', 40); p.render('valley')

def night():
    p = Piece(58, 3, 5).part('cl', 'celesta', 46, 92, 90).part('harp', 'harp', 82, 82, 86).part('str', 'slow', 64, 80, 92).part('ch', 'choir', 64, 58, 100).part('cel', 'cello', 84, 84, 80).part('fl', 'recorder', 40, 56, 90)
    A = ['B2 F#3 D4', 'G2 D3 B3', 'D3 A3 F#4', 'A2 E3 C#4', 'B2 F#3 D4', 'E2 B2 G3', 'F#2 C#3 A3', 'F#2 C#3 A#3']; B = ['G2 D3 B3', 'D3 A3 F#4', 'E2 B2 G3', 'B2 F#3 D4', 'G2 D3 B3', 'A2 E3 C#4', 'D3 A3 F#4', 'D3 A3 F#4']
    p.roll('harp', 0, A[:4], [0, 1, 2, None, 1, None], .5, 42, 3); p.swell('str', 0, 12, 20, 60); p.chords('str', 2, A[2:4], 32)
    T1 = 'F#5:2 E5:1 | D5:3 | A5:2 F#5:1 | E5:3 | D5:1 F#5:1 B5:1 | B5:2 G5:1 | A5:1 G5:1 F#5:1 | F#5:3'; T2 = 'G5:2 F#5:1 | F#5:1 E5:1 D5:1 | E5:2 G5:1 | F#5:3 | B5:2 A5:1 | A5:1 G5:1 E5:1 | F#5:3 | D5:3'
    for k, b in enumerate((4, 20)): p.roll('harp', b, A + B, [0, 1, 2, None, 1, None], .5, 42, 3); p.chords('str', b, A + B, 34 + 8 * k); p.breathe('str', b, 16, 50, 80 + 10 * k); p.line('cl', b, T1, 56 - 6 * k); p.line('cl', b + 8, T2, 56 - 6 * k)
    p.chords('ch', 20, [' '.join(c.split()[1:]) for c in A + B], 40); p.breathe('ch', 20, 16, 40, 82, 4); p.line('cel', 20, 'D4:2 C#4:1 | B3:3 | F#3:2 A3:1 | C#4:3 | D4:3 | G3:3 | A3:2 F#3:1 | A#3:3 | B3:2 D4:1 | A3:3 | G3:3 | F#3:3 | D4:2 B3:1 | C#4:3 | A3:3 | F#3:3', 58)
    b = 36; p.roll('harp', b, ['G2 D3 B3', 'D3 A3 F#4', 'G2 D3 B3', 'D3 A3 F#4'], [0, 1, 2, None, None, None], .5, 38, 4); p.line('fl', b, 'A4:1.5 B4:.5 D5:1 | D5:3 | A4:1.5 B4:.5 D5:1 | D5:3', 44); p.chords('str', b, ['G2 D3 B3', 'D3 A3 F#4', 'G2 D3 B3', 'D3 A3 F#4'], 30); p.swell('str', b * 3, (b + 4) * 3, 70, 24); p.render('night', lufs=-21)

def ember():
    p = Piece(88, 4, 7).part('gt', 'guitar', 44, 96, 60).part('dul', 'dulcimer', 88, 62, 74).part('ob', 'cor', 58, 100, 78).part('fl', 'recorder', 40, 66, 84).part('str', 'slow', 68, 78, 84).part('cel', 'cello', 80, 86, 70).part('dr', 'tom', 64, 72, 60).part('tk', 'taiko', 70, 58, 80)
    E = ['E2 B2 E3 G#3', 'F2 C3 F3 A3', 'E2 B2 E3 G#3', 'D2 A2 D3 F3']; F_ = ['A2 E3 A3 C4', 'G2 D3 G3 B3', 'F2 C3 F3 A3', 'E2 B2 E3 G#3']
    beat = lambda b, m, v=54: [(p.note('dr', (b + i) * 4 + t, .5, 'E2' if t in (0, 2.5) else 'B2', v + (12 if t == 0 else 0) - (10 if t in (1.5, 3.5) else 0))) for i in range(m) for t in (0, 1.5, 2.5, 3, 3.5)]
    p.roll('gt', 0, E, [0, 1, 2, 3, 2, 1, 3, 2], .5, 58); p.chords('str', 0, ['E2 B2'] * 4, 34); p.swell('str', 0, 16, 24, 70)
    T1 = 'B4:3 C5:.5 B4:.5 | A4:1.5 G#4:.5 F4:2 | E4:1 G#4:1 B4:2 | A4:1 F4:1 D4:2 | E4:1.5 F4:.5 G#4:1 A4:1 | B4:1 C5:1 D5:1 C5:1 | B4:1.5 A4:.5 G#4:1 F4:1 | E4:4'; T2 = 'E5:2 D5:1 C5:1 | D5:1.5 C5:.5 B4:2 | C5:1 B4:1 A4:1 F4:1 | G#4:1 A4:1 B4:2 | E5:2 F5:.5 E5:.5 D5:1 | D5:1 C5:1 B4:2 | A4:1 B4:.5 A4:.5 G#4:1 F4:1 | E4:4'
    for k, b in enumerate((4, 22)): p.roll('gt', b, E + E + F_ + F_, [0, 1, 2, 3, 1, 2, 3, 2], .5, 58); beat(b, 16, 50 + 6 * k); p.line('ob', b, T1, 74); p.line('ob' if not k else 'fl', b + 8, T2, 78, up=0); p.chords('str', b, E + E + F_ + F_, 38 + 6 * k); p.breathe('str', b, 16, 54, 88)
    p.line('cel', 22, 'E3:4 | F3:4 | E3:4 | D3:4 | E3:4 | F3:4 | E3:2 D3:2 | E3:4 | A3:4 | G3:4 | F3:4 | E3:4 | A3:4 | G3:4 | F3:4 | E3:4', 58); p.line('dul', 30, 'E5:.5 -:.5 E5:.5 D5:.5 C5:1 -:1 | D5:.5 -:.5 D5:.5 C5:.5 B4:1 -:1 | C5:.5 B4:.5 A4:1 -:2 | B4:1 G#4:1 E4:2', 48)
    p.roll('gt', 20, ['E2 B2 E3 G#3'] * 2, [0, 1, 2, 3, 2, 1, 3, 2], .5, 50); p.chords('str', 20, ['E2 B2 E3'] * 2, 34)
    for t in (16, 88, 120): p.note('tk', t, 3, 'E2', 58)
    p.roll('gt', 38, ['E2 B2 E3 G#3', 'F2 C3 F3 A3', 'E2 B2 E3 G#3'], [0, 1, 2, 3, 2, 1, None, None], .5, 48); p.line('ob', 38, '-:4 | A4:1 G#4:1 F4:2 | E4:5', 52); p.chords('str', 38, ['E2 B2', 'F2 C3', 'E2 B2 E3'], 34); p.swell('str', 152, 164, 70, 26); p.render('ember', lufs=-20)

def moss():
    p = Piece(66, 4, 9).part('mar', 'marimba', 48, 84, 66).part('pz', 'pizz', 80, 74, 66).part('harp', 'harp', 36, 78, 78).part('cl', 'clarinet', 70, 90, 76).part('fl', 'flute', 44, 80, 84).part('str', 'slow', 64, 80, 86).part('bn', 'bassoon', 88, 74, 72).part('ch', 'choir', 64, 44, 100)
    A = ['G2 D3 Bb3 D4', 'C3 G3 E4 G4', 'G2 D3 Bb3 D4', 'F2 C3 A3 C4', 'G2 D3 Bb3 D4', 'Eb3 Bb3 D4 G4', 'C3 G3 E4 A4', 'D3 A3 D4 F#4']; pat = [0, 2, 3, 1, 2, 3, 1, 2]
    p.roll('mar', 0, A[:4], pat, .5, 46, 1); p.chords('str', 1, A[1:4], 30); p.swell('str', 0, 16, 20, 64)
    T1 = 'D5:2 C5:1 Bb4:1 | C5:1.5 Bb4:.5 G4:2 | Bb4:1 A4:.5 G4:.5 D4:2 | F4:1 A4:1 C5:2 | D5:2 F5:1 D5:1 | Eb5:1.5 D5:.5 Bb4:2 | E5:1 D5:1 C5:1 A4:1 | A4:4'; T2 = 'G5:2 F5:1 D5:1 | E5:1.5 D5:.5 C5:2 | D5:1 C5:.5 Bb4:.5 G4:2 | A4:1 C5:1 F5:2 | D5:1 F5:1 A5:2 | G5:1.5 F5:.5 D5:2 | C5:1 D5:1 E5:1 G5:1 | F#5:4'
    for k, b in enumerate((4, 20)): p.roll('mar', b, A + A, pat, .5, 46, 1); p.chords('str', b, A + A, 36 + 6 * k); p.breathe('str', b, 16, 50, 82); p.line('cl', b, T1, 68); p.line('fl', b + 8, T2, 66); p.roll('pz', b, A + A, [0, None, None, 1, None, None, 2, None], .5, 48, .6)
    p.line('bn', 20, 'G3:4 | E3:4 | D3:4 | C3:4 | G3:2 Bb3:2 | G3:4 | A3:4 | A3:2 F#3:2', 52); p.line('bn', 28, 'Bb3:4 | G3:4 | G3:4 | A3:4 | Bb3:4 | Bb3:4 | C4:4 | A3:4', 50); p.chords('ch', 28, ['D4 G4', 'E4 G4', 'D4 G4', 'C4 F4', 'D4 G4', 'Eb4 G4', 'E4 A4', 'D4 F#4'], 38); p.breathe('ch', 28, 8, 40, 76, 4); p.roll('harp', 12, A, [0, 1, 2, 3, None, None, None, None], .25, 44, 4); p.roll('harp', 28, A, [0, 1, 2, 3, None, None, None, None], .25, 46, 4)
    p.roll('mar', 36, ['G2 D3 Bb3 D4', 'C3 G3 E4 G4', 'G2 D3 G3 D4'], [0, 2, 3, 1, None, None, None, None], .5, 40, 1); p.line('cl', 36, 'D5:2 C5:1 Bb4:1 | C5:4 | G4:5', 48); p.chords('str', 36, ['G2 D3 Bb3 D4', 'C3 G3 E4', 'G2 D3 G3 D4'], 32); p.swell('str', 144, 156, 64, 24); p.render('moss', lufs=-20)

def peaks():
    p = Piece(60, 4, 11).part('ch', 'choir', 64, 72, 104).part('hi', 'slow', 50, 74, 96).part('low', 'slow', 80, 88, 90).part('hn', 'horn', 84, 98, 96).part('cl', 'celesta', 40, 70, 100).part('harp', 'harp', 88, 72, 90).part('vn', 'violin', 46, 70, 96).part('tp', 'timp', 64, 60, 90).part('bs', 'bass', 70, 80, 70)
    A = ['E2 B2 E3 G3', 'C2 G2 E3 G3', 'G2 D3 G3 B3', 'D2 A2 F#3 A3', 'E2 B2 E3 G3', 'C2 G2 E3 A3', 'A2 E3 A3 C4', 'B2 F#3 B3 D#4']; B = ['C3 G3 C4 E4', 'D3 A3 D4 F#4', 'E3 B3 E4 G4', 'G2 D3 B3 D4', 'C3 G3 C4 E4', 'D3 A3 D4 F#4', 'E3 B3 E4 G4', 'E3 B3 E4 G#4']
    p.chords('low', 0, ['E2 B2'] * 4, 36); p.swell('low', 0, 16, 20, 80)
    for i, (t, k) in enumerate([(2, 'B5'), (3, 'E6'), (6.5, 'F#6'), (10, 'B5'), (11, 'G6'), (14.5, 'E6')]): p.note('cl', t, 3, k, 40)
    T1 = 'E4:3 F#4:1 | G4:2 E4:2 | D4:3 B3:1 | A3:4 | E4:3 F#4:1 | G4:2 A4:2 | C5:2 B4:1 A4:1 | B4:4'; T2 = 'E5:2 D5:1 C5:1 | D5:3 A4:1 | B4:2 G4:2 | B4:2 D5:2 | E5:2 G5:2 | F#5:3 D5:1 | E5:4 | E5:4'
    b = 4; p.chords('low', b, A, 44); p.breathe('low', b, 8, 62, 96); p.line('hn', b, T1, 66); p.chords('hi', b + 4, ['B4 E5', 'C5 E5', 'C5 E5', 'B4 D#5'], 30)
    b = 12; p.chords('low', b, B, 50); p.breathe('low', b, 8, 72, 108); p.chords('ch', b, ['E4 G4 C5', 'D4 F#4 A4', 'E4 G4 B4', 'D4 G4 B4', 'E4 G4 C5', 'F#4 A4 D5', 'G4 B4 E5', 'G#4 B4 E5'], 50); p.breathe('ch', b, 8, 60, 104); p.line('vn', b, T2, 66); p.chords('bs', b, low(B), 54); p.roll('harp', b, B, [0, 1, 2, 3, None, None, None, None], .25, 50, 4)
    b = 20; p.chords('low', b, A, 54); p.breathe('low', b, 8, 78, 112); p.line('hn', b, T1, 76); p.line('vn', b, T1, 58, up=12); p.chords('ch', b, ['E4 G4 B4', 'E4 G4 C5', 'D4 G4 B4', 'D4 F#4 A4', 'E4 G4 B4', 'E4 A4 C5', 'E4 A4 C5', 'D#4 F#4 B4'], 48); p.breathe('ch', b, 8, 60, 100); p.chords('bs', b, low(A), 58)
    for t in (80, 96, 108, 110, 111): p.note('tp', t, 2, 'E2' if t < 108 else 'B2', 52 if t < 108 else 44 + (t - 108) * 6)
    b = 28; p.chords('low', b, ['E2 B2 E3 G#3', 'A2 E3 A3 C#4', 'E2 B2 E3 G#3', 'E2 B2 E3 G#3'], 40); p.swell('low', b * 4, (b + 4) * 4, 92, 26); p.chords('ch', b, ['E4 G#4 B4', 'E4 A4 C#5', 'E4 G#4 B4', 'E4 B4'], 38); p.swell('ch', b * 4, (b + 4) * 4, 84, 24); p.line('hn', b, 'B3:1.5 C#4:.5 E4:2 | -:4 | B3:1.5 C#4:.5 E4:6', 50)
    for t, k in [(114, 'G#6'), (115, 'B5'), (119, 'E6'), (122, 'C#6'), (123, 'B5')]: p.note('cl', t, 2 if t < 116 else 4, k, 36)
    p.render('peaks', lufs=-20)

def storm():
    """No tune, only weight: it comes up under whatever is played when the magus tears the land about."""
    p = Piece(108, 4, 13).part('cs', 'strings', 78, 104, 50).part('vs', 'strings', 50, 84, 58).part('bs', 'bass', 70, 100, 44).part('tr', 'trombone', 84, 84, 66).part('hn', 'horn', 44, 92, 72).part('tb', 'tuba', 72, 88, 60).part('tk', 'taiko', 64, 110, 70).part('tp', 'timp', 60, 92, 70).part('ch', 'choir', 64, 64, 90).part('hi', 'trem', 52, 66, 80)
    R = ['D2', 'D2', 'Bb1', 'Bb1', 'G1', 'G1', 'A1', 'A1'] * 2 + ['D2', 'D2', 'F2', 'F2', 'G1', 'G1', 'Bb1', 'A1'] * 2
    for i, k in enumerate(R):
        k = n(k); t = i * 4
        for j, q in enumerate([0, 0, 12, 0, 0, 10, 0, 7]): p.note('cs', t + j * .5, .32, k + 12 + q, 74 + (16 if j in (0, 2, 5) else 0), .006)
        p.note('bs', t, 1.8, k + 12, 84, .006); p.note('bs', t + 2.5, 1.2, k + 12, 76, .006)
        if i >= 8:
            for j, q in enumerate([12, 15, 19, 15, 12, 15, 22, 19]): p.note('vs', t + j * .5, .3, k + 24 + q - (12 if k > 40 else 0), 58 + (12 if j % 4 == 0 else 0), .006)
        for q, v in [(0, 100), (1.5, 66), (2.5, 84), (3.5, 60)] + ([(3, 74), (3.25, 58)] if i % 4 == 3 else []): p.note('tk', t + q, 1, 'D2' if q in (0, 2.5) else 'A2', v, .006)
        if i % 2 == 0: p.note('tp', t, 2, 'D2' if k % 12 in (2, 7, 10) else 'A2', 80, .006)
    C = {'D2': 'D3 A3 D4', 'Bb1': 'Bb2 F3 D4', 'G1': 'G2 D3 Bb3', 'A1': 'A2 E3 C#4', 'F2': 'F2 C3 A3'}
    held = lambda i: [(i, 7.7)] if R[i] == R[i + 1] else [(i, 3.8), (i + 1, 3.8)]
    for i in range(0, 32, 2):
        for h, d in held(i):
            for k in C[R[h]].split(): p.note('tr', h * 4, d, k, 66)
            p.note('tb', h * 4, d, C[R[h]].split()[0], 70)
        p.swell('tr', i * 4, i * 4 + 6, 44, 104); p.swell('tr', i * 4 + 6, i * 4 + 8, 104, 44)
    p.line('hn', 8, 'D4:3 E4:1 | F4:4 | D4:3 C4:1 | Bb3:4 | Bb3:3 C4:1 | D4:4 | E4:3 C#4:1 | A3:4', 84); p.line('hn', 24, 'A4:3 G4:1 | F4:4 | A4:3 Bb4:1 | C5:4 | Bb4:3 A4:1 | G4:4 | F4:4 | E4:4', 90)
    for i in range(16, 32, 2):
        for h, d in held(i):
            for k in C[R[h]].split()[1:]: p.note('ch', h * 4, d, n(k) + 12, 62)
            p.note('hi', h * 4, d, n(C[R[h]].split()[2]) + 12, 54); p.note('hi', h * 4, d, n(C[R[h]].split()[1]) + 24, 48)
    p.breathe('ch', 16, 16, 64, 108, 4); p.render('storm', loop=32, lufs=-19)

def found():
    p = Piece(90, 4, 17).part('harp', 'harp', 44, 100, 80).part('str', 'slow', 64, 90, 86).part('gl', 'glock', 40, 62, 90).part('hn', 'horn', 86, 84, 86).part('fl', 'flute', 54, 80, 80)
    for i, k in enumerate(['D3', 'F#3', 'A3', 'B3', 'D4', 'F#4', 'A4', 'B4', 'D5', 'F#5', 'A5', 'D6']): p.note('harp', i * .11, 4, k, 48 + i * 3, .003)
    p.chords('str', 0, ['G2 D3 B3 D4', 'D3 A3 D4 F#4'], 52, .5); p.swell('str', 0, 2, 50, 100); p.swell('str', 2, 5, 100, 40); p.line('hn', 0, 'A3:.75 B3:.25 D4:4', 66); p.line('fl', 0, '-:1 A5:.5 B5:.5 D6:2.5', 56); p.note('gl', 1.4, 3, 'D6', 50); p.note('gl', 2, 3, 'A6', 40); p.render('found', tail=3, lufs=-20)

def dawn():
    """The first look at the valley, and each new country."""
    p = Piece(72, 4, 19).part('str', 'strings', 60, 100, 80).part('low', 'slow', 80, 94, 76).part('hn', 'horn', 88, 104, 84).part('br', 'brass', 70, 62, 84).part('harp', 'harp', 40, 92, 76).part('tp', 'timp', 64, 84, 80).part('ch', 'choir', 64, 66, 100).part('gl', 'glock', 36, 54, 90).part('vn', 'violin', 46, 80, 84)
    p.chords('low', 0, ['D2 A2 D3', 'G2 D3 B3', 'B1 F#2 D3', 'G2 D3 B3', 'E2 B2 G3', 'A2 E3 C#4', 'D2 A2 D3 F#3'], 62); p.swell('low', 0, 8, 40, 112); p.line('hn', 0, 'A3:1.5 B3:.5 D4:2 | D4:1 E4:1 F#4:2 | F#4:1.5 E4:.5 D4:2 | G4:2 F#4:1 E4:1 | E4:3 G4:1 | E4:2 C#4:2 | D4:5', 86)
    p.line('vn', 2, 'D5:1.5 E5:.5 F#5:2 | G5:2 A5:1 B5:1 | B5:3 G5:1 | A5:2 E5:2 | F#5:5', 78); p.line('str', 2, 'D5:1.5 E5:.5 F#5:2 | G5:2 A5:1 B5:1 | B5:3 G5:1 | A5:2 E5:2 | F#5:5', 70); p.chords('ch', 2, ['F#4 B4', 'G4 B4', 'G4 B4 E5', 'A4 C#5 E5', 'A4 D5 F#5'], 56); p.swell('ch', 8, 16, 40, 108); p.chords('br', 3, ['G3 B3 D4', 'E3 G3 B3', 'A3 C#4 E4', 'D3 A3 D4 F#4'], 58)
    p.roll('harp', 0, ['D3 F#3 A3 D4 F#4 A4 D5 A4', 'G2 D3 G3 B3 D4 G4 B4 D5', 'B2 D3 F#3 B3 D4 F#4 B4 D5', 'G2 D3 G3 B3 D4 G4 B4 D5', 'E3 G3 B3 E4 G4 B4 E5 G5', 'A2 E3 A3 C#4 E4 A4 C#5 E5'], range(8), .5, 60)
    for t, v in [(0, 60), (7, 50), (7.5, 58), (8, 88), (16, 76), (20, 60), (21, 60), (22, 68), (22.5, 72), (23, 78), (23.5, 84), (24, 94)]: p.note('tp', t, 2, 'A2' if 20 <= t < 24 else 'D2' if t != 16 else 'E2', v, .004)
    p.note('gl', 24, 4, 'D6', 60); p.note('gl', 8, 4, 'F#6', 50); p.swell('low', 24, 29, 112, 50); p.render('dawn', tail=4, lufs=-18)

ALL = [valley, night, ember, moss, peaks, storm, found, dawn]
if __name__ == '__main__':
    for f in ALL:
        if len(sys.argv) < 2 or f.__name__ in sys.argv[1:]: f()
