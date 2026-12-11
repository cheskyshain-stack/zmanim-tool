def check_chair_geometry(page):
    drawings = page.get_drawings()
    chairs = [drawing for drawing in drawings if
              [item[0] for item in drawing['items']] ==
              ['c', 'l', 'c', 'l', 'c', 'l', 'l', 'l']]
    assert len(chairs) == 171, ('Keep every rounded table chair, excluding pillars', len(chairs))
    # MuPDF bounds include the Bezier control points: 12 wide by 14 - 1/3 high.
    for chair in chairs:
        rect = chair['rect']
        assert abs(rect.width / rect.height - 36 / 41) < .003, ('Chair stretched on paper', rect)
        assert chair['fill'] is None, 'Regular chairs keep their unfilled outline'
    rav = [drawing for drawing in drawings if
           [item[0] for item in drawing['items']] in
           (['l', 're', 'l', 'l'], ['l', 'qu', 'l', 'l'])]
    assert len(rav) == 1, 'Keep the distinct Rav chair'
    rect = rav[0]['rect']
    assert abs(rect.width / rect.height - 20 / 19) < .003, ('Rav chair stretched on paper', rect)
