"""Check rendered chart ink, including rules and images, inside printer side margins."""
import json
import sys

import fitz

document = fitz.open(sys.argv[1])
# Half a point allows for the table border and raster antialiasing at the inset.
edge_pixels = int((72 * 0.25 - 0.5) * 2)
for number, page in enumerate(document, 1):
    image = page.get_pixmap(matrix=fitz.Matrix(2, 2), colorspace=fitz.csGRAY, alpha=False)
    samples = image.samples
    for y in range(image.height):
        row = y * image.stride
        assert min(samples[row:row + edge_pixels]) >= 245, (
            "Printed ink enters the left quarter-inch margin", number, y)
        assert min(samples[row + image.width - edge_pixels:row + image.width]) >= 245, (
            "Printed ink enters the right quarter-inch margin", number, y)

print(json.dumps({"pages": len(document), "sideMarginsInches": 0.25, "inkInsideMargins": True}))
