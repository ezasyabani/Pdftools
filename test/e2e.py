import sys, os, zipfile
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__))
T=os.path.join(HERE,'samples')+'/'; OUT=os.path.join(HERE,'out')+'/'; os.makedirs(OUT,exist_ok=True)
URL='file://'+os.path.join(os.path.dirname(HERE),'dist','pdf-lokal.html')
errs=[]
from PIL import Image
Image.new('RGB',(800,600),(200,80,60)).save(T+'foto.jpg'); Image.new('RGBA',(300,500),(30,120,200,255)).save(T+'g.png')
def run(page, tool, files, setup=None, expect_err=None):
    page.goto(URL+'#'+tool); page.wait_for_selector('#loading', state='detached', timeout=20000)
    page.set_input_files('#picker', [T+f for f in files])
    page.wait_for_selector('#workArea:not(.hidden)')
    page.wait_for_timeout(600)
    if setup: setup(page)
    if expect_err:
        page.click('#go'); page.wait_for_timeout(1500)
        s=page.inner_text('#status'); print(tool,'ERR->',s); return s
    with page.expect_download(timeout=30000) as d:
        page.click('#go')
    dl=d.value; p=OUT+tool+'_'+dl.suggested_filename; dl.save_as(p)
    print(tool,'->',dl.suggested_filename, os.path.getsize(p), page.inner_text('#resultInfo'))
    return p
with sync_playwright() as pw:
    b=pw.chromium.launch(); ctx=b.new_context(accept_downloads=True, offline=True)
    page=ctx.new_page(); page.on('console', lambda m: m.type=='error' and errs.append(m.text)); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(URL); page.wait_for_selector('#loading', state='detached', timeout=20000); page.screenshot(path=OUT+'home.png', full_page=True)
    run(page,'merge',['a.pdf','b.pdf'])
    run(page,'split',['b.pdf'])
    run(page,'split',['b.pdf'],lambda p:(p.check('input[value=ranges]'),p.fill('#o_ranges','1-2, 3-5')))
    run(page,'split',['b.pdf'],lambda p:(p.check('input[value=extract]'),p.fill('#o_ranges','99')),expect_err=True)
    def org(p):
        p.wait_for_timeout(800); btns=p.query_selector_all('.fcard .tools button'); btns[0].click(); p.query_selector_all('.fcard .tools button')[3].click(); p.screenshot(path=OUT+'organize.png',full_page=True)
    run(page,'organize',['b.pdf'],org)
    run(page,'remove',['b.pdf'],lambda p:p.fill('#o_del','2,4'))
    run(page,'rotate',['a.pdf','b.pdf'])
    run(page,'compress',['b.pdf'])
    run(page,'img2pdf',['foto.jpg','g.png'])
    run(page,'pdf2img',['a.pdf'])
    run(page,'watermark',['r.pdf'],lambda p:p.select_option('#o_wp','tile'))
    run(page,'numbers',['r.pdf'])
    run(page,'numbers',['b.pdf'],lambda p:(p.select_option('#o_nf','Halaman {n} dari {t}'),p.select_option('#o_np','br')))
    run(page,'protect',['a.pdf'],lambda p:(p.fill('#o_p1','abc'),p.fill('#o_p2','abc')))
    run(page,'unlock',['locked.pdf'],lambda p:p.fill('#o_up','salah'),expect_err=True)
    run(page,'unlock',['locked.pdf'],lambda p:p.fill('#o_up','rahasia'))
    run(page,'merge',['locked.pdf','a.pdf'],expect_err=True)
    page.screenshot(path=OUT+'last.png', full_page=True)
    b.close()
print('ERRORS:',errs)
