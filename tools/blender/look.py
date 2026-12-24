"""python tools/blender/look.py DIR NAME OUT "ex,ey,ez,tx,ty,tz,fov;..." [w h cols]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sculpt import preview
d, n, o, sh = sys.argv[1:5]; w, h, c = [int(x) for x in (sys.argv[5:] + ["0"])[:3]] if len(sys.argv) > 6 else (600, 750, 0)
preview(d, n, [((a[0], a[1], a[2]), (a[3], a[4], a[5]), a[6]) for a in ([float(x) for x in q.split(',')] for q in sh.split(';'))], w, h, o, cols=c or None)
