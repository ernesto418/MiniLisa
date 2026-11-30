"""Creates the sample folders used by the tests in tests/.work/fixtures (all data is invented).

  notas/      Word, PDF (2 pages), MHT (OneNote web export, German), Excel, PowerPoint with notes,
              Markdown, text and a broken .docx — in three project subfolders
  compartida/ a shared folder (another app's _version.json, _purged.json and .lock files),
              generic JSON, a broken JSON, a text file and an image (unsupported)
  indice/     empty folder used as the separate index location
"""
import json, os, quopri, shutil
from pathlib import Path
from docx import Document
from pptx import Presentation
from openpyxl import Workbook
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

FX = Path(__file__).resolve().parent / '.work' / 'fixtures'

def notas(d):
    for sub in ['Proyecto Alfa', 'Projekt Beta', 'Proyecto Gamma']: (d / sub).mkdir(parents=True)
    doc = Document()
    doc.add_heading('Acta de reunión – Proyecto Alfa (12/03/2026)', 1)
    doc.add_paragraph('Asistentes: Laura Gómez (jefa de proyecto), Martin Weber, Ana Ruiz.')
    doc.add_heading('Estado del proyecto', 2)
    doc.add_paragraph('El proyecto Alfa lleva un retraso de tres semanas. El proveedor Hidrotec entregó las bombas hidráulicas tarde porque tuvo problemas con su propia fábrica en Valencia.')
    doc.add_paragraph('Además, las primeras pruebas de presión fallaron y hubo que repetirlas, lo que añadió una semana más al calendario.')
    doc.add_heading('Presupuesto', 2)
    doc.add_paragraph('El presupuesto aprobado es de 120.000 €. Por ahora se han gastado 87.500 €. Se espera un sobrecoste de unos 9.000 € por el transporte urgente.')
    t = doc.add_table(rows=3, cols=2)
    for i, (a, b) in enumerate([('Partida', 'Importe'), ('Bombas', '54.000 €'), ('Transporte urgente', '9.000 €')]):
        t.cell(i, 0).text = a; t.cell(i, 1).text = b
    doc.add_heading('Próximos pasos', 2)
    doc.add_paragraph('Laura enviará el nuevo calendario el viernes. La entrega final al cliente pasa del 15 de abril al 6 de mayo.')
    doc.save(d / 'Proyecto Alfa/Acta reunión 2026-03-12.docx')

    c = canvas.Canvas(str(d / 'Proyecto Alfa/Informe de calidad.pdf'), pagesize=A4)
    y = 800
    for line in ['Informe de calidad - Proyecto Alfa', '', 'Pruebas de presión de las bombas hidráulicas.', 'Primera ronda (20/02/2026): 3 de 10 bombas no superaron la prueba a 16 bar.', 'Causa: juntas mal montadas por el proveedor.']:
        c.drawString(60, y, line); y -= 18
    c.showPage(); y = 800
    for line in ['Segunda ronda (05/03/2026): las 10 bombas superaron la prueba.', 'Tolerancia medida: 0,4 mm, dentro del valor permitido de 0,5 mm.']:
        c.drawString(60, y, line); y -= 18
    c.save()

    html = '''<html><head><meta charset="utf-8"><title>Besprechung Projekt Beta</title></head><body>
<p>Besprechung Projekt Beta – 03.04.2026</p><p>Teilnehmer: Jonas Müller, Laura Gómez, Petra Schäfer</p>
<p><b>Lieferverzug:</b> Die Software-Schnittstelle zum ERP-System ist zwei Wochen im Verzug, weil die Testumgebung des Kunden nicht verfügbar war.</p>
<p><b>Budget:</b> Budgetüberschreitung von ca. 6&nbsp;% wegen zusätzlicher Beraterstunden. Freigabe durch Herrn Schäfer nötig.</p>
<p>Nächster Termin: Go-live am 2. Juni. Risiko: Schulung der Lagermitarbeiter noch nicht geplant.</p></body></html>'''
    qp = quopri.encodestring(html.encode('utf-8')).decode('ascii')
    (d / 'Projekt Beta/Besprechung 2026-04-03.mht').write_text(
        'MIME-Version: 1.0\nContent-Type: multipart/related; boundary="----=_NextPart_01DA"\n\n------=_NextPart_01DA\n'
        'Content-Location: file:///C:/Besprechung.htm\nContent-Transfer-Encoding: quoted-printable\nContent-Type: text/html; charset="utf-8"\n\n'
        + qp + '\n------=_NextPart_01DA--\n', newline='\r\n')

    wb = Workbook(); ws = wb.active; ws.title = 'Kosten'
    for row in [('Posten', 'Plan', 'Ist'), ('Beraterstunden', '40000', '46500'), ('Schulung', '5000', '0')]: ws.append(row)
    wb.save(d / 'Projekt Beta/Kosten Beta.xlsx')

    p = Presentation()
    s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = 'Kick-off Project Gamma'; s.placeholders[1].text = 'Goal: replace the warehouse scanners in Hamburg by Q3.'
    s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = 'Risks'; s.placeholders[1].text = 'Supplier lead time of 10 weeks.\nWi-Fi coverage in hall 4 is weak.'
    s.notes_slide.notes_text_frame.text = 'Ask IT for a Wi-Fi survey before ordering.'
    p.save(d / 'Proyecto Gamma/Kickoff Gamma.pptx')

    (d / 'Proyecto Gamma/Notas.md').write_text('# Notas Gamma\n\n## Cobertura wifi\nEl estudio de cobertura wifi de la nave 4 está pedido a IT para la semana 18.\n', encoding='utf-8')
    (d / 'ideas sueltas.txt').write_text('Ideas para el equipo\n\nRevisar el contrato de mantenimiento de las carretillas elevadoras antes de diciembre.\n', encoding='utf-8')
    (d / 'Proyecto Alfa/roto.docx').write_bytes(b'esto no es un zip')

def shared(d):
    data = d / 'Datos'; data.mkdir(parents=True); (d / 'Otros').mkdir()
    # files another app keeps in a folder it shares with other people
    (data / '_version.json').write_text(json.dumps({'counter': 12, 'module': 'System', 'savedBy': 'ernesto', 'savedAt': '2026-11-20'}))
    (data / '_purged.json').write_text('{"purged": []}')
    (data / 'module-System-USER-ernesto.lock').write_text('{}')
    (d / 'Otros/contactos.json').write_text(json.dumps({'empresa': 'Hidrotec', 'contactos': [{'nombre': 'Marta Vidal', 'rol': 'Comercial', 'id': 'c-01'}, {'nombre': 'Klaus Berg', 'rol': 'Soporte técnico', 'notas': 'Responsable de las bombas hidráulicas'}]}, ensure_ascii=False), encoding='utf-8')
    (d / 'Otros/tareas.json').write_text(json.dumps([{'titulo': 'Revisar juntas de las bombas', 'estado': 'abierta', 'uuid': '9b2e1f0c-1111-4a2b-8c3d-000000000001'}, {'titulo': 'Pedir estudio wifi nave 4', 'estado': 'hecha'}], ensure_ascii=False), encoding='utf-8')
    (d / 'Otros/roto.json').write_text('{ esto no es json')
    (d / 'ideas sueltas.txt').write_text('Ideas: organizar una formación sobre la herramienta de tickets.', encoding='utf-8')
    (d / 'imagen.png').write_bytes(b'\x89PNG fake')

def main():
    shutil.rmtree(FX, ignore_errors=True)
    notas(FX / 'notas'); shared(FX / 'compartida'); (FX / 'indice').mkdir(parents=True); (FX / 'indice' / '.keep').write_text('')
    print('fixtures in', FX)

if __name__ == '__main__':
    main()
