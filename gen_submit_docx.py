# -*- coding: utf-8 -*-
"""把 选题设想-提交版.md 转成 Word，放到桌面。"""
import re
import os
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

SRC = r"C:\Users\Pomelo\Desktop\启航AI黑客松\选题设想-提交版.md"
OUT = r"C:\Users\Pomelo\Desktop\选题设想-提交版.docx"

FONT_CN = "微软雅黑"
FONT_EN = "Calibri"


def set_font(run, size=10.5, bold=False, color=None):
    run.font.name = FONT_EN
    run.font.size = Pt(size)
    run.font.bold = bold
    run._element.rPr.rFonts.set(qn("w:eastAsia"), FONT_CN)
    if color:
        run.font.color.rgb = RGBColor(*color)


def add_runs_with_bold(par, text, size=10.5, color=None):
    """把 **加粗** 解析成 bold run，其余普通。"""
    parts = re.split(r"(\*\*.+?\*\*)", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            run = par.add_run(part[2:-2])
            set_font(run, size=size, bold=True, color=color)
        else:
            run = par.add_run(part)
            set_font(run, size=size, bold=False, color=color)


def shade_cell(cell, hexcolor):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:fill"), hexcolor)
    tcPr.append(shd)


def parse_table_block(lines, i):
    """从 lines[i] 开始解析连续的表格行，返回 (rows, next_i)。"""
    rows = []
    while i < len(lines) and lines[i].strip().startswith("|"):
        raw = lines[i].strip()
        cells = [c.strip() for c in raw.strip("|").split("|")]
        if not all(re.fullmatch(r":?-{3,}:?", c) for c in cells):
            rows.append(cells)
        i += 1
    return rows, i


def add_table(doc, rows):
    ncols = max(len(r) for r in rows)
    table = doc.add_table(rows=len(rows), cols=ncols)
    table.style = "Table Grid"
    for ri, row in enumerate(rows):
        for ci in range(ncols):
            text = row[ci] if ci < len(row) else ""
            cell = table.cell(ri, ci)
            cell.paragraphs[0].text = ""
            par = cell.paragraphs[0]
            add_runs_with_bold(par, text, size=9.5)
            if ri == 0:
                for run in par.runs:
                    run.font.bold = True
                shade_cell(cell, "DCE6F1")
    doc.add_paragraph()


def main():
    with open(SRC, "r", encoding="utf-8") as f:
        lines = f.read().splitlines()

    doc = Document()
    for section in doc.sections:
        section.top_margin = Cm(2.2)
        section.bottom_margin = Cm(2.2)
        section.left_margin = Cm(2.5)
        section.right_margin = Cm(2.5)

    i = 0
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        if stripped.startswith("|"):
            rows, i = parse_table_block(lines, i)
            add_table(doc, rows)
            continue

        if stripped.startswith("# "):
            par = doc.add_paragraph()
            par.alignment = WD_ALIGN_PARAGRAPH.CENTER
            run = par.add_run(stripped[2:])
            set_font(run, size=16, bold=True, color=(0x1F, 0x3B, 0x63))
            i += 1
            continue

        if stripped.startswith("## "):
            par = doc.add_paragraph()
            par.paragraph_format.space_before = Pt(12)
            run = par.add_run(stripped[3:])
            set_font(run, size=13, bold=True, color=(0x1F, 0x3B, 0x63))
            i += 1
            continue

        if stripped.startswith("### "):
            par = doc.add_paragraph()
            run = par.add_run(stripped[4:])
            set_font(run, size=11.5, bold=True, color=(0x2E, 0x54, 0x8A))
            i += 1
            continue

        if stripped.startswith("- "):
            par = doc.add_paragraph(style="List Bullet")
            add_runs_with_bold(par, stripped[2:])
            i += 1
            continue

        par = doc.add_paragraph()
        par.paragraph_format.space_after = Pt(6)
        add_runs_with_bold(par, stripped)
        i += 1

    doc.save(OUT)
    print("saved:", OUT)
    print("paragraphs:", len(doc.paragraphs), "tables:", len(doc.tables))


if __name__ == "__main__":
    main()
