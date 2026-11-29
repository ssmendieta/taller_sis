"""Dibuja PNG desde el subconjunto de secuencia Mermaid usado en Sprint 4.

Requiere Python y matplotlib. No abre navegador ni necesita servicios externos.
Soporta participantes, mensajes, notas, alt/else/loop/opt/end y autonumber.
"""
import argparse
from pathlib import Path
import re
import textwrap
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path)
parser.add_argument('--titulo', required=True)
args = parser.parse_args()
personas, filas, pila = {}, [], []
for line in args.source.read_text().splitlines():
    line = line.strip()
    if not line or line.startswith('%%') or line in ('sequenceDiagram', 'autonumber'):
        continue
    m = re.fullmatch(r'(?:actor|participant) (\w+) as (.+)', line)
    if m:
        personas[m[1]] = m[2]; continue
    m = re.fullmatch(r'(\w+)(-->>|->>)(\w+):\s*(.+)', line)
    if m:
        assert m[1] in personas and m[3] in personas, line
        filas.append(('mensaje', m[1], m[3], m[4], m[2])); continue
    m = re.fullmatch(r'Note over ([\w,]+):\s*(.+)', line)
    if m:
        assert all(p in personas for p in m[1].split(',')), line
        filas.append(('nota', m[2])); continue
    m = re.fullmatch(r'(alt|loop|opt|else)\s+(.+)', line)
    if m:
        if m[1] == 'else': assert pila and pila[-1] == 'alt', line
        else: pila.append(m[1])
        filas.append(('condicion', f'{m[1]}: {m[2]}')); continue
    if line == 'end':
        assert pila, 'end sin bloque'
        pila.pop(); filas.append(('fin',)); continue
    raise ValueError('Sintaxis no soportada: ' + line)
assert not pila, 'Bloque sin cerrar'
assert 2 <= len(personas) <= 5, 'Se esperan entre 2 y 5 participantes'
posiciones = {p: i * 3 for i, p in enumerate(personas)}
anchos, alturas = [], []
for f in filas:
    ancho = max(28, int(abs(posiciones[f[1]] - posiciones[f[2]]) * 17)) if f[0] == 'mensaje' else 120
    lineas = textwrap.wrap(f[3] if f[0] == 'mensaje' else f[1] if len(f) > 1 else '', ancho)
    anchos.append('\n'.join(lineas))
    alturas.append(.36 + .19 * len(lineas) + (.22 if f[0] == 'mensaje' and f[1] == f[2] else 0) if f[0] != 'fin' else .18)
alto = 1.5 + sum(alturas)
fig, ax = plt.subplots(figsize=(15, alto * .66), facecolor='white')
ax.set(xlim=(-1.6, max(posiciones.values()) + 1.6), ylim=(alto, -.6))
ax.axis('off')
ax.set_title(args.titulo, fontsize=16, fontweight='bold', loc='left', pad=18, color='#173b62')
for p, x in posiciones.items():
    ax.plot([x, x], [.55, alto - .2], color='#a8b4c1', lw=.8, ls=(0, (4, 4)), zorder=0)
    ax.add_patch(FancyBboxPatch((x-1.25, -.12), 2.5, .64, boxstyle='round,pad=.05', fc='#e9f1fa', ec='#5480ad'))
    ax.text(x, .2, '\n'.join(textwrap.wrap(personas[p], 22)), ha='center', va='center', fontsize=10, color='#173b62')
y, numero = .8, 0
for f, texto, h in zip(filas, anchos, alturas):
    if f[0] == 'mensaje':
        numero += 1
        x1, x2 = posiciones[f[1]], posiciones[f[2]]
        flecha_y = y + h - .10
        ax.text((x1+x2)/2 if x1 != x2 else x1+.75, y, f'{numero}. {texto}', ha='center', va='top', fontsize=9.3, color='#253747', bbox=dict(facecolor='white', edgecolor='none', pad=1))
        estilo = '--' if f[4] == '-->>' else '-'
        if x1 == x2:
            ax.plot([x1, x1+.8, x1+.8], [flecha_y-.15, flecha_y-.15, flecha_y], color='#32618f', lw=1.2)
            x1 += .8
        ax.add_patch(FancyArrowPatch((x1, flecha_y), (x2, flecha_y), arrowstyle='-|>', mutation_scale=11, lw=1.15, linestyle=estilo, color='#32618f'))
    elif f[0] != 'fin':
        ax.text(-1.4, y+.06, texto, ha='left', va='top', fontsize=9.6, color='#374151', bbox=dict(facecolor='#fff4d6' if f[0] == 'nota' else '#eef2f6', edgecolor='none', pad=5))
    else:
        ax.plot([-1.4, max(posiciones.values())+1.4], [y+.05, y+.05], color='#d5dee7', lw=.6)
    y += h
fig.savefig(args.source.with_suffix('.png'), dpi=140, bbox_inches='tight', facecolor='white')
plt.close(fig)
print(args.source.with_suffix('.png'))
