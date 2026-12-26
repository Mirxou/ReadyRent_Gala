#!/usr/bin/env python3
"""تحويل إغلاقات best-effort المنسوخة حرفياً إلى bestEffort/errorMessage"""
import os, re, glob

ROOT = '/home/z/my-project/src'
TERNARY = 'e instanceof Error ? e.message : String(e)'

# النمط أ: .catch((e) => logger.error("CTX", "MSG", { error: <ternary> }))
re_a = re.compile(
    r'\.catch\(\(e\) => logger\.error\("([^"]+)", "([^"]+)", \{ error: '
    + re.escape(TERNARY) + r' \}\)\)'
)
# النمط ب: السببية الثلاثية داخل logger.error ديناميكي (سطر واحد أو متعدد)
TERNARY_RE = re.compile(re.escape(TERNARY))

changed_files = {}
total_a, total_b = 0, 0

for path in glob.glob(os.path.join(ROOT, '**', '*.ts'), recursive=True) + \
            glob.glob(os.path.join(ROOT, '**', '*.tsx'), recursive=True):
    if os.path.basename(path) == 'logger.ts':
        continue
    src = open(path, encoding='utf-8').read()
    orig = src
    na = len(re_a.findall(src))
    if na:
        src = re_a.sub(r'.catch(bestEffort("\1", "\2"))', src)
        total_a += na
    nb = len(TERNARY_RE.findall(src))
    if nb:
        src = TERNARY_RE.sub('errorMessage(e)', src)
        total_b += nb
    if src == orig:
        continue
    # تصحيح الاستيراد
    needs_b, needs_a = 'errorMessage(e)' in src, 'bestEffort(' in src
    imports = []
    if needs_b: imports.append('errorMessage')
    if needs_a: imports.append('bestEffort')
    imp_line = 'import { ' + ', '.join(imports) + ' } from "@/lib/logger";'
    m = re.search(r'import \{ logger \} from "@/lib/logger";', src)
    if m:
        # دمج داخل استيراد logger الموجود
        existing = m.group(0)
        names = ['logger'] + imports
        merged = 'import { ' + ', '.join(names) + ' } from "@/lib/logger";'
        src = src.replace(existing, merged, 1)
    else:
        # لا يوجد استيراد logger — أضف سطراً جديداً بعد آخر import
        lines = src.split('\n')
        last_imp = max((i for i, l in enumerate(lines) if l.startswith('import ')), default=-1)
        lines.insert(last_imp + 1, imp_line)
        src = '\n'.join(lines)
    open(path, 'w', encoding='utf-8').write(src)
    changed_files[os.path.relpath(path, ROOT)] = (na, nb)

print(f'النمط أ (bestEffort): {total_a} موقعاً')
print(f'النمط ب (errorMessage): {total_b} موقعاً')
print(f'الملفات المعدلة: {len(changed_files)}')
for f, (na, nb) in sorted(changed_files.items()):
    print(f'  {f}: أ={na} ب={nb}')
