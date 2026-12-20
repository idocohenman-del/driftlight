"""Render real gameplay frames for README / link-preview images.
Usage: python3 tools/capture.py LEVEL(1-based) STEP OUT.png [W H]
Replays the solver's recorded inputs for LEVEL, freezes the game at sim step STEP and screenshots it."""
import json, subprocess, sys, os, tempfile
lvl, stop, out = int(sys.argv[1]) - 1, int(sys.argv[2]), sys.argv[3]
W, H = (sys.argv[4], sys.argv[5]) if len(sys.argv) > 5 else ('1200', '630')
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sol = json.load(open(os.path.join(root, 'tests/solutions.json')))
js = r"""
(function () {
  var S = __S__, A = __A__, M = __M__, L = __L__, STOP = __STOP__, n = 0;
  function go() {
    var D = window.__driftlight;
    try {
      D.input = function () {
        if (n >= STOP) D.frozen = true;
        var a = A[S[Math.floor(n / M)]] || { x: 0 }, t = n % M; n++;
        return { left: a.x < 0, right: a.x > 0, up: a.y < 0, down: a.y > 0 && !!a.dash, jump: a.jump > 0,
                 jumpPressed: a.jump === 1 && t === 0, dash: !!a.dash, dashPressed: !!a.dash && t === 0 };
      };
      D.manual = true;
      D.startLevel(L);
      var now = performance.now();
      for (var k = 0; k < 5000 && !D.frozen; k++) { now += 1000 / 60; D.tick(now); }
      for (k = 0; k < 2; k++) { now += 1000 / 60; D.tick(now); }
      document.title = 'OK t=' + D.sim.time.toFixed(2) + ' n=' + n + ' frozen=' + D.frozen;
      var pre = document.createElement('pre'); pre.id = 'cap'; pre.textContent = document.querySelector('canvas').toDataURL('image/png'); document.body.appendChild(pre);
    } catch (e) { document.title = 'ERR ' + e.message; }
  }
  window.addEventListener('load', function () { setTimeout(go, 200); });
})();
"""
js = (js.replace('__S__', json.dumps(sol['solutions'][str(lvl)])).replace('__A__', json.dumps(sol['actions']))
        .replace('__M__', str(sol['macro'])).replace('__L__', str(lvl)).replace('__STOP__', str(stop)))
html = open(os.path.join(root, 'index.html')).read().replace('</body>', '<script>' + js + '</script></body>')
tmp = tempfile.NamedTemporaryFile('w', suffix='.html', delete=False); tmp.write(html); tmp.close()
base = ['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
        f'--window-size={W},{H}', '--virtual-time-budget=6000']
dom = subprocess.run(base + ['--dump-dom', 'file://' + tmp.name], capture_output=True, text=True).stdout
title = dom.split('<title>')[1].split('</title>')[0] if '<title>' in dom else '?'
import base64, re
m = re.search(r'<pre id="cap">data:image/png;base64,([^<]+)</pre>', dom)
open(out, 'wb').write(base64.b64decode(m.group(1)))
print(out, title)
