"""
字体子集化：扫描 src 下全部源码出现的字符，把 ZCOOL KuaiLe 裁剪成
仅包含游戏实际用字的 woff2，消除对 Google Fonts 外网依赖。
运行：python tools/subset-font.py
"""
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
TTF = ROOT / "tools" / "font-src" / "ZCOOLKuaiLe-Regular.ttf"
OUT = ROOT / "public" / "fonts" / "zcool-kuaile-subset.woff2"

chars: set[str] = set()
# ASCII 可打印字符全量保留（数字/英文/标点，体积影响极小）
for code in range(0x20, 0x7F):
    chars.add(chr(code))
# 源码中出现的所有字符（含中文、全角标点、特殊符号）
for path in SRC.rglob("*.ts"):
    chars.update(path.read_text(encoding="utf-8"))
# index.html 中的标题等文案
chars.update((ROOT / "index.html").read_text(encoding="utf-8"))
# 常见兜底符号，避免后续新增文案时缺字
chars.update("·、，。！？：；（）【】《》—…→↑↓←★☆♥◆□▲●✓✕%＋")

text = "".join(sorted(chars))
glyph_file = ROOT / "tools" / "font-src" / "glyphs.txt"
glyph_file.write_text(text, encoding="utf-8")
print(f"唯一字符数: {len(chars)}")

cmd = [
    sys.executable, "-m", "fontTools.subset", str(TTF),
    f"--text-file={glyph_file}",
    "--flavor=woff2",
    f"--output-file={OUT}",
    "--layout-features=*",
    "--no-hinting",
    "--desubroutinize",
]
subprocess.run(cmd, check=True)
size_kb = OUT.stat().st_size / 1024
print(f"输出: {OUT.relative_to(ROOT)}  {size_kb:.1f} KB")
