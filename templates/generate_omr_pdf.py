"""Zero-dependency generator for the printable A4 100-MCQ + 3-digit Roll Number
OMR Answer Sheet (TEMPLATE v2).

Generates:
  - omr_sheet_100mcq_a4.pdf  (vector PDF 1.4, exact A4 210x297 mm)
  - omr_sheet_100mcq_a4.svg  (vector SVG)

Every coordinate MUST match `lib/core/omr_sheet_template.dart` so OpenCV
perspective warping hits the exact center of all 400 answer bubbles and
all 30 Roll Number bubbles.
"""

from pathlib import Path

MM_TO_PT = 72.0 / 25.4

# Single-source-of-truth geometry (mirrors lib/core/omr_sheet_template.dart)
PAGE_W = 210.0
PAGE_H = 297.0
FIDUCIAL_SIZE = 8.0
FIDUCIAL_OFFSET = 14.0
INNER_W = PAGE_W - 2 * FIDUCIAL_OFFSET  # 182.0 mm
INNER_H = PAGE_H - 2 * FIDUCIAL_OFFSET  # 269.0 mm

ORIENT_X = 10.0
ORIENT_Y = 6.0
ORIENT_W = 10.0
ORIENT_H = 4.0

# 3-digit Roll Number Bubble Grid (000-999)
ROLL_DIGITS = 3
ROLL_BOX_X = 131.0
ROLL_BOX_Y = 7.0
ROLL_BOX_W = 41.0
ROLL_BOX_H = 56.0
ROLL_LABEL_W = 8.0
ROLL_COL_W = 10.5
ROLL_GRID_TOP = 18.0
ROLL_ROW_PITCH = 4.45
ROLL_BUBBLE_R = 1.7

# 100-MCQ Grid
OPTIONS = ["A", "B", "C", "D"]
COLS = 4
ROWS_PER_COL = 25
TOTAL_Q = 100

GRID_MARGIN_X = 5.0
LABEL_W = 7.5
OPT_CELL_W = 7.75
COL_GUTTER = 6.0
COL_TOTAL_W = LABEL_W + 4 * OPT_CELL_W  # 38.5 mm

GRID_TOP = 71.0
ROW_PITCH = 7.5
BUBBLE_R = 2.4


def col_start_x(col: int) -> float:
    return GRID_MARGIN_X + col * (COL_TOTAL_W + COL_GUTTER)


def roll_bubble_center_inner(col: int, digit: int) -> tuple[float, float]:
    cx = ROLL_BOX_X + ROLL_LABEL_W + (col + 0.5) * ROLL_COL_W
    cy = ROLL_GRID_TOP + (digit + 0.5) * ROLL_ROW_PITCH
    return cx, cy


def bubble_center_inner(q_num: int, opt_idx: int) -> tuple[float, float]:
    zero = q_num - 1
    col = zero // ROWS_PER_COL
    row = zero % ROWS_PER_COL
    cx = col_start_x(col) + LABEL_W + (opt_idx + 0.5) * OPT_CELL_W
    cy = GRID_TOP + (row + 0.5) * ROW_PITCH
    return cx, cy


def pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def pdf_circle_ops(cx_mm: float, cy_mm: float, r_mm: float) -> str:
    k = 0.5522847498 * r_mm
    cx = cx_mm * MM_TO_PT
    cy = (PAGE_H - cy_mm) * MM_TO_PT
    r = r_mm * MM_TO_PT
    kp = k * MM_TO_PT
    return (
        f"{cx + r:.3f} {cy:.3f} m "
        f"{cx + r:.3f} {cy + kp:.3f} {cx + kp:.3f} {cy + r:.3f} {cx:.3f} {cy + r:.3f} c "
        f"{cx - kp:.3f} {cy + r:.3f} {cx - r:.3f} {cy + kp:.3f} {cx - r:.3f} {cy:.3f} c "
        f"{cx - r:.3f} {cy - kp:.3f} {cx - kp:.3f} {cy - r:.3f} {cx:.3f} {cy - r:.3f} c "
        f"{cx + kp:.3f} {cy - r:.3f} {cx + r:.3f} {cy - kp:.3f} {cx + r:.3f} {cy:.3f} c S"
    )


def pdf_rect_ops(x_mm: float, y_top_mm: float, w_mm: float, h_mm: float, op: str) -> str:
    x = x_mm * MM_TO_PT
    y = (PAGE_H - (y_top_mm + h_mm)) * MM_TO_PT
    return f"{x:.3f} {y:.3f} {w_mm * MM_TO_PT:.3f} {h_mm * MM_TO_PT:.3f} re {op}"


def pdf_text(x_mm: float, y_baseline_mm: float, text: str, font: str = "F1", size: float = 8.0, gray: float = 0.0) -> str:
    x = x_mm * MM_TO_PT
    y = (PAGE_H - y_baseline_mm) * MM_TO_PT
    return f"BT /{font} {size:.2f} Tf {gray:.2f} g {x:.3f} {y:.3f} Td ({pdf_escape(text)}) Tj ET"


def build_pdf() -> bytes:
    o = FIDUCIAL_OFFSET
    ops: list[str] = []

    # 1. Four solid black corner registration marks
    ops.append("0 g")
    for cx, cy in [
        (o, o),
        (PAGE_W - o, o),
        (PAGE_W - o, PAGE_H - o),
        (o, PAGE_H - o),
    ]:
        ops.append(pdf_rect_ops(cx - FIDUCIAL_SIZE / 2, cy - FIDUCIAL_SIZE / 2, FIDUCIAL_SIZE, FIDUCIAL_SIZE, "f"))

    # 2. Asymmetric top-left orientation bar
    ops.append(pdf_rect_ops(o + ORIENT_X, o + ORIENT_Y, ORIENT_W, ORIENT_H, "f"))

    # 3. Left header title & instructions
    ops.append(pdf_text(o + 5.0, o + 18.0, "GRADE 10 MATHEMATICS - OMR SHEET (100 MCQs)", "F2", 11.2, 0.0))
    ops.append(pdf_text(o + 5.0, o + 22.3, "Fill bubbles completely with dark pen or HB pencil. Keep the 4 black corner squares clean.", "F1", 6.8, 0.35))

    # 4. Left header boxes (Student Name, Class/Section, Date)
    ops.append("0.35 G 0.6 w")
    ops.append(pdf_rect_ops(o + 5.0, o + 28.0, 118.0, 12.0, "S"))
    ops.append(pdf_text(o + 6.5, o + 31.3, "STUDENT NAME", "F2", 6.0, 0.4))
    ops.append(pdf_rect_ops(o + 5.0, o + 45.0, 66.0, 11.0, "S"))
    ops.append(pdf_text(o + 6.5, o + 48.3, "CLASS / SECTION", "F2", 6.0, 0.4))
    ops.append(pdf_rect_ops(o + 75.0, o + 45.0, 48.0, 11.0, "S"))
    ops.append(pdf_text(o + 76.5, o + 48.3, "DATE", "F2", 6.0, 0.4))
    ops.append(pdf_text(o + 5.0, o + 61.0, "Bubble your 3-digit Roll No. on the right (e.g., 7 -> 007, 42 -> 042).", "F1", 6.3, 0.35))

    # 5. Right header: 3-digit Roll Number Bubble Box
    rx = o + ROLL_BOX_X
    ry = o + ROLL_BOX_Y
    ops.append("0 G 0.65 w")
    ops.append(pdf_rect_ops(rx, ry, ROLL_BOX_W, ROLL_BOX_H, "S"))
    ops.append(pdf_text(rx + 6.5, ry + 3.2, "ROLL NUMBER (000-999)", "F2", 5.8, 0.0))

    # Write-in digit boxes
    ops.append("0.35 G 0.5 w")
    for col in range(ROLL_DIGITS):
        bx = rx + ROLL_LABEL_W + col * ROLL_COL_W + 0.75
        ops.append(pdf_rect_ops(bx, o + 11.6, ROLL_COL_W - 1.5, 5.2, "S"))

    # Digit labels 0..9 + 30 Roll bubbles
    ops.append("0 G 0.55 w")
    for d in range(10):
        _, cy_in = roll_bubble_center_inner(0, d)
        ops.append(pdf_text(rx + 3.2, o + cy_in + 0.9, str(d), "F2", 6.4, 0.15))
        for col in range(ROLL_DIGITS):
            cx_in, cy_in = roll_bubble_center_inner(col, d)
            ops.append(pdf_circle_ops(o + cx_in, o + cy_in, ROLL_BUBBLE_R))

    # 6. Header divider line
    y_div = (PAGE_H - (o + 64.5)) * MM_TO_PT
    ops.append(f"0.2 G 0.8 w {(o + 5.0) * MM_TO_PT:.3f} {y_div:.3f} m {(o + INNER_W - 5.0) * MM_TO_PT:.3f} {y_div:.3f} l S")

    # 7. Column frames + A/B/C/D headers
    grid_h = ROWS_PER_COL * ROW_PITCH
    for col in range(COLS):
        left = o + col_start_x(col)
        ops.append("0.55 G 0.45 w")
        ops.append(pdf_rect_ops(left, o + GRID_TOP, COL_TOTAL_W, grid_h, "S"))
        for opt_idx, opt in enumerate(OPTIONS):
            opt_cx = left + LABEL_W + (opt_idx + 0.5) * OPT_CELL_W
            ops.append(pdf_text(opt_cx - 1.0, o + GRID_TOP - 1.8, opt, "F2", 7.4, 0.0))

    # 8. Subtle row guides, question numbers 01..100, and 400 bubbles
    for q in range(1, TOTAL_Q + 1):
        zero = q - 1
        col = zero // ROWS_PER_COL
        row = zero % ROWS_PER_COL
        left = o + col_start_x(col)
        _, cy_in = bubble_center_inner(q, 0)
        cy = o + cy_in

        if row % 5 == 4 and row < ROWS_PER_COL - 1:
            yg = (PAGE_H - (o + GRID_TOP + (row + 1) * ROW_PITCH)) * MM_TO_PT
            ops.append(f"0.78 G 0.35 w {left * MM_TO_PT:.3f} {yg:.3f} m {(left + COL_TOTAL_W) * MM_TO_PT:.3f} {yg:.3f} l S")

        label = f"{q:02d}"
        lx = left + (1.6 if q < 100 else 0.9)
        ops.append(pdf_text(lx, cy + 1.0, label, "F2", 6.8, 0.15))

        ops.append("0 G 0.65 w")
        for opt_idx in range(4):
            cx_in, cy_in = bubble_center_inner(q, opt_idx)
            ops.append(pdf_circle_ops(o + cx_in, o + cy_in, BUBBLE_R))

    # 9. Footer print-scale note
    ops.append(pdf_text(o + 5.0, o + INNER_H - 4.0, "TEMPLATE v2 | 100 MCQ + ROLL NO. BUBBLES | PRINT A4 AT 100% SCALE (DO NOT FIT TO PAGE)", "F1", 6.0, 0.4))

    stream_bytes = "\n".join(ops).encode("ascii")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        f"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W * MM_TO_PT:.3f} {PAGE_H * MM_TO_PT:.3f}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj\n".encode("ascii"),
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n",
        f"6 0 obj << /Length {len(stream_bytes)} >> stream\n".encode("ascii") + stream_bytes + b"\nendstream endobj\n",
    ]

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)

    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))

    out.extend(
        f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(out)


def build_svg() -> str:
    o = FIDUCIAL_OFFSET
    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{PAGE_W}mm" height="{PAGE_H}mm" viewBox="0 0 {PAGE_W} {PAGE_H}">',
        f'  <rect x="0" y="0" width="{PAGE_W}" height="{PAGE_H}" fill="white"/>',
    ]

    # 4 fiducials
    for cx, cy in [(o, o), (PAGE_W - o, o), (PAGE_W - o, PAGE_H - o), (o, PAGE_H - o)]:
        lines.append(
            f'  <rect x="{cx - FIDUCIAL_SIZE / 2}" y="{cy - FIDUCIAL_SIZE / 2}" '
            f'width="{FIDUCIAL_SIZE}" height="{FIDUCIAL_SIZE}" fill="black"/>'
        )

    # Orientation bar
    lines.append(
        f'  <rect x="{o + ORIENT_X}" y="{o + ORIENT_Y}" width="{ORIENT_W}" height="{ORIENT_H}" fill="black"/>'
    )

    # Left header
    lines.append(
        f'  <text x="{o + 5}" y="{o + 18}" font-family="Helvetica, Arial, sans-serif" '
        f'font-size="3.9" font-weight="bold">GRADE 10 MATHEMATICS - OMR SHEET (100 MCQs)</text>'
    )
    lines.append(
        f'  <text x="{o + 5}" y="{o + 22.3}" font-family="Helvetica, Arial, sans-serif" '
        f'font-size="2.4" fill="#555">Fill bubbles completely with dark pen or HB pencil. Keep the 4 black corner squares clean.</text>'
    )
    lines.append(f'  <rect x="{o + 5}" y="{o + 28}" width="118" height="12" fill="none" stroke="#555" stroke-width="0.22"/>')
    lines.append(f'  <text x="{o + 6.5}" y="{o + 31.3}" font-family="Helvetica, Arial, sans-serif" font-size="2.1" font-weight="bold" fill="#666">STUDENT NAME</text>')
    lines.append(f'  <rect x="{o + 5}" y="{o + 45}" width="66" height="11" fill="none" stroke="#555" stroke-width="0.22"/>')
    lines.append(f'  <text x="{o + 6.5}" y="{o + 48.3}" font-family="Helvetica, Arial, sans-serif" font-size="2.1" font-weight="bold" fill="#666">CLASS / SECTION</text>')
    lines.append(f'  <rect x="{o + 75}" y="{o + 45}" width="48" height="11" fill="none" stroke="#555" stroke-width="0.22"/>')
    lines.append(f'  <text x="{o + 76.5}" y="{o + 48.3}" font-family="Helvetica, Arial, sans-serif" font-size="2.1" font-weight="bold" fill="#666">DATE</text>')
    lines.append(f'  <text x="{o + 5}" y="{o + 61}" font-family="Helvetica, Arial, sans-serif" font-size="2.2" fill="#555">Bubble your 3-digit Roll No. on the right (e.g., 7 -&gt; 007, 42 -&gt; 042).</text>')

    # Right header: Roll Number bubble box
    rx = o + ROLL_BOX_X
    ry = o + ROLL_BOX_Y
    lines.append(f'  <rect x="{rx}" y="{ry}" width="{ROLL_BOX_W}" height="{ROLL_BOX_H}" fill="none" stroke="black" stroke-width="0.24"/>')
    lines.append(f'  <text x="{rx + ROLL_BOX_W / 2}" y="{ry + 3.2}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="2.0" font-weight="bold">ROLL NUMBER (000-999)</text>')
    for col in range(ROLL_DIGITS):
        bx = rx + ROLL_LABEL_W + col * ROLL_COL_W + 0.75
        lines.append(f'  <rect x="{bx:.3f}" y="{o + 11.6}" width="{ROLL_COL_W - 1.5}" height="5.2" fill="none" stroke="#555" stroke-width="0.18"/>')
    for d in range(10):
        _, cy_in = roll_bubble_center_inner(0, d)
        lines.append(f'  <text x="{rx + ROLL_LABEL_W - 1.4}" y="{o + cy_in + 0.85:.3f}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="2.25" font-weight="bold" fill="#222">{d}</text>')
        for col in range(ROLL_DIGITS):
            cx_in, cy_in = roll_bubble_center_inner(col, d)
            lines.append(
                f'  <circle cx="{o + cx_in:.3f}" cy="{o + cy_in:.3f}" r="{ROLL_BUBBLE_R}" '
                f'fill="none" stroke="black" stroke-width="0.22"/>'
            )

    lines.append(f'  <line x1="{o + 5}" y1="{o + 64.5}" x2="{o + INNER_W - 5}" y2="{o + 64.5}" stroke="#333" stroke-width="0.3"/>')

    # Columns & headers
    grid_h = ROWS_PER_COL * ROW_PITCH
    for col in range(COLS):
        left = o + col_start_x(col)
        lines.append(f'  <rect x="{left}" y="{o + GRID_TOP}" width="{COL_TOTAL_W}" height="{grid_h}" fill="none" stroke="#888" stroke-width="0.18"/>')
        for opt_idx, opt in enumerate(OPTIONS):
            opt_cx = left + LABEL_W + (opt_idx + 0.5) * OPT_CELL_W
            lines.append(
                f'  <text x="{opt_cx}" y="{o + GRID_TOP - 1.8}" text-anchor="middle" '
                f'font-family="Helvetica, Arial, sans-serif" font-size="2.6" font-weight="bold">{opt}</text>'
            )

    # 100 rows x 4 bubbles
    for q in range(1, TOTAL_Q + 1):
        zero = q - 1
        col = zero // ROWS_PER_COL
        row = zero % ROWS_PER_COL
        left = o + col_start_x(col)
        _, cy_in = bubble_center_inner(q, 0)
        cy = o + cy_in
        if row % 5 == 4 and row < ROWS_PER_COL - 1:
            yg = o + GRID_TOP + (row + 1) * ROW_PITCH
            lines.append(f'  <line x1="{left}" y1="{yg}" x2="{left + COL_TOTAL_W}" y2="{yg}" stroke="#ccc" stroke-width="0.14"/>')
        lines.append(
            f'  <text x="{left + LABEL_W - 1.2}" y="{cy + 0.85}" text-anchor="end" '
            f'font-family="Helvetica, Arial, sans-serif" font-size="2.35" font-weight="bold" fill="#222">{q:02d}</text>'
        )
        for opt_idx in range(4):
            cx_in, cy_in = bubble_center_inner(q, opt_idx)
            lines.append(
                f'  <circle cx="{o + cx_in:.3f}" cy="{o + cy_in:.3f}" r="{BUBBLE_R}" '
                f'fill="none" stroke="black" stroke-width="0.24"/>'
            )

    lines.append(
        f'  <text x="{o + 5}" y="{o + INNER_H - 4}" font-family="Helvetica, Arial, sans-serif" '
        f'font-size="2.05" fill="#666">TEMPLATE v2 | 100 MCQ + ROLL NO. BUBBLES | PRINT A4 AT 100% SCALE (DO NOT FIT TO PAGE)</text>'
    )
    lines.append("</svg>")
    return "\n".join(lines) + "\n"


def main() -> None:
    out_dir = Path(__file__).resolve().parent
    pdf_path = out_dir / "omr_sheet_100mcq_a4.pdf"
    svg_path = out_dir / "omr_sheet_100mcq_a4.svg"
    pdf_path.write_bytes(build_pdf())
    svg_path.write_text(build_svg(), encoding="utf-8")
    print(f"Generated: {pdf_path} ({pdf_path.stat().st_size} bytes)")
    print(f"Generated: {svg_path} ({svg_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
