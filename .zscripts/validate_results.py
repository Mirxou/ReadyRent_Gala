#!/usr/bin/env python3
"""التحقق من صلاحية مخرجات المراجعين العشرين"""
import json, os, glob

BASE = '/home/z/my-project/.desloppify/subagents/runs/20261225_184335/results'
files = sorted(glob.glob(os.path.join(BASE, 'batch-*.raw.txt')),
               key=lambda p: int(''.join(c for c in os.path.basename(p) if c.isdigit())))
ok, bad = [], []
for f in files:
    name = os.path.basename(f)
    try:
        raw = open(f, encoding='utf-8', errors='replace').read()
        # إزالة أسوار ماركداون إن وجدت
        txt = raw.strip()
        if txt.startswith('```'):
            parts = txt.split('```')
            for part in parts:
                part = part.strip()
                if part.startswith('json'):
                    part = part[4:]
                if part.startswith('{'):
                    txt = part
                    break
        else:
            start = txt.find('{')
            if start > 0:
                txt = txt[start:]
        d = json.loads(txt)
        dims = d.get('assessments', {})
        issues = d.get('issues', [])
        judged = d.get('dimension_judgment', {})
        if dims and judged:
            dim_name = list(dims.keys())[0]
            ok.append((name, dim_name, dims[dim_name], len(issues)))
        else:
            bad.append((name, 'بنية ناقصة: assessments/judgment'))
    except Exception as e:
        bad.append((name, repr(e)[:90]))

print('=== الملفات الصالحة ===')
for name, dim, score, ni in ok:
    print(f'{name}: {dim} = {score} ({ni} بنداً)')
print(f'=== الملفات المعطوبة: {bad if bad else "لا شيء"} ===')
print(f'النتيجة: {len(ok)}/20 صالحة')
