"""Optional second-kernel verification after THREAD_CAD_QA_DIR=<dir> npm test.

Run: python cad-step-qa.py <dir>
Requires CadQuery/OCP; the site itself does not need Python.
"""
from math import cos, isclose, pi, radians, sin, tan
from pathlib import Path
import sys

from cadquery import importers
from OCP.IntCurvesFace import IntCurvesFace_ShapeIntersector
from OCP.gp import gp_Dir, gp_Lin, gp_Pnt

directory = Path(sys.argv[1])
for piece in ("Male", "Female"):
    shape = importers.importStep(str(directory / f"ThreadLab-{piece}-D30-P4-L12.stp")).val()
    is_female = piece == "Female"
    assert len(shape.Solids()) == 1 and shape.isValid()
    assert isclose(shape.BoundingBox().zlen, 12, abs_tol=0.0001)
    assert isclose(shape.Volume(), 4064.71537 if is_female else 7929.66514, abs_tol=0.02)

    hit = IntCurvesFace_ShapeIntersector()
    hit.Load(shape.wrapped, 1e-6)
    # Sample the exact STEP surfaces, not the STL, at both ends and several pitches.
    max_error = 0
    for z in (0.03, 0.76, 1.0, 1.35, 2.0, 3.25, 4.02, 8.12, 11.98):
        for theta in (0, pi / 2, pi, 4.934):
            ray = gp_Lin(gp_Pnt(0, 0, z), gp_Dir(cos(theta), sin(theta), 0))
            hit.Perform(ray, 10, 17)
            assert hit.NbPnt() == 1, (piece, z, theta)
            dz = abs((z - theta / (2 * pi) * 4 + 2) % 4 - 2)
            desired = 15 - min(1.0, max(0, (dz - 0.4) / tan(radians(50))))
            if is_female:
                desired += 0.20
            error = abs(hit.WParameter(1) - desired)
            assert error < 0.0001, (piece, z, theta, error)
            max_error = max(max_error, error)

    # No center-axis intersection with the female: entry and exit are both open.
    hit.Perform(gp_Lin(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), -0.1, 12.1)
    assert hit.NbPnt() == (0 if is_female else 2)
    print(f"{piece}: valid single solid, correct phase and dimensions, max radial sample error {max_error:.6f} mm")
