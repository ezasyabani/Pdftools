import sys, os, zipfile
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__))
T=os.path.join(HERE,'samples')+'/'; OUT=os.path.join(HERE,'out')+'/'; os.makedirs(OUT,exist_ok=True)
DIST=os.path.join(os.path.dirname(HERE),'dist')
URL='file://'+os.path.join(DIST,'index.html')
SLUG={'merge':'gabung','split':'pisah','organize':'atur-halaman','remove':'hapus-halaman','rotate':'putar','compress':'kompres','img2pdf':'gambar-ke-pdf','pdf2img':'pdf-ke-gambar','watermark':'watermark','numbers':'nomor-halaman','protect':'kunci','unlock':'buka-kunci','ocr':'ocr','totext':'pdf-ke-teks','edit':'edit','sign':'tanda-tangan','forms':'isi-formulir','crop':'potong','redact':'sensor','compare':'bandingkan'}
def T_URL(t): return 'file://'+os.path.join(DIST,'alat',SLUG[t]+'.html')
errs=[]
from PIL import Image
Image.new('RGB',(800,600),(200,80,60)).save(T+'foto.jpg'); Image.new('RGBA',(300,500),(30,120,200,255)).save(T+'g.png')
def run(page, tool, files, setup=None, expect_err=None):
    page.goto(T_URL(tool)); page.wait_for_selector('#loading', state='detached', timeout=20000)
    page.set_input_files('#picker', [T+f for f in files])
    page.wait_for_selector('#workArea:not(.hidden)')
    page.wait_for_timeout(600)
    if setup: setup(page)
    if expect_err:
        page.click('#go'); page.wait_for_timeout(1500)
        s=page.inner_text('#status'); print(tool,'ERR->',s); return s
    page.click('#go')
    page.wait_for_selector('#resultArea:not(.hidden)', timeout=30000)
    page.wait_for_function("document.querySelectorAll('#rgrid canvas, #rgrid img').length>0 || document.querySelector('#rgrid .more')", timeout=15000)
    with page.expect_download(timeout=30000) as d:
        page.click('#dl')
    dl=d.value; p=OUT+tool+'_'+dl.suggested_filename; dl.save_as(p)
    print(tool,'->',dl.suggested_filename, os.path.getsize(p), page.inner_text('#resultInfo'))
    return p
with sync_playwright() as pw:
    b=pw.chromium.launch(); ctx=b.new_context(accept_downloads=True, offline=True)
    page=ctx.new_page(); page.on('console', lambda m: m.type=='error' and errs.append(m.text)); page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(URL); page.screenshot(path=OUT+'home.png', full_page=True)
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
    # --- preview features ---
    page.set_viewport_size({'width':1280,'height':860})
    # 1) result preview + viewer
    run(page,'watermark',['b.pdf'])
    page.screenshot(path=OUT+'result.png')
    page.click('#rgrid .fcard'); page.wait_for_selector('#vCanvas canvas'); page.wait_for_timeout(300)
    assert 'Halaman 1 / 5' in page.inner_text('#vPage'), page.inner_text('#vPage')
    page.keyboard.press('ArrowRight'); page.wait_for_timeout(500)
    assert 'Halaman 2 / 5' in page.inner_text('#vPage')
    page.screenshot(path=OUT+'viewer.png'); page.keyboard.press('Escape')
    assert page.is_hidden('#viewer'); print('viewer OK')
    # 2) edit settings keeps state
    page.click('#edit'); assert page.is_visible('#workArea'); print('edit OK')
    # 3) live preview reacts
    page.goto(T_URL('numbers')); page.wait_for_selector('#loading', state='detached')
    page.set_input_files('#picker',[T+'b.pdf']); page.wait_for_selector('#pv canvas', timeout=15000)
    page.select_option('#o_nf','Halaman {n} dari {t}'); page.wait_for_timeout(900)
    page.click('#pvNext'); page.wait_for_timeout(900)
    assert 'hal. 2/5' in page.inner_text('#pvInfo'); page.screenshot(path=OUT+'live_numbers.png'); print('live numbers OK')
    page.goto(T_URL('watermark')); page.wait_for_selector('#loading', state='detached')
    page.set_input_files('#picker',[T+'r.pdf']); page.wait_for_selector('#pv canvas', timeout=15000)
    page.fill('#o_wt','DRAFT'); page.select_option('#o_wp','tile'); page.wait_for_timeout(900); page.screenshot(path=OUT+'live_wm.png')
    page.click('#pv'); page.wait_for_selector('#vCanvas canvas'); page.keyboard.press('Escape'); print('live wm OK')
    # 4) click-to-select pages
    page.goto(T_URL('remove')); page.wait_for_selector('#loading', state='detached')
    page.set_input_files('#picker',[T+'b.pdf']); page.wait_for_selector('.fcard.pick'); page.wait_for_timeout(800)
    c=page.query_selector_all('.fcard.pick'); c[1].click(); page.query_selector_all('.fcard.pick')[2].click(); page.query_selector_all('.fcard.pick')[4].click()
    assert page.input_value('#o_del')=='2-3, 5', page.input_value('#o_del')
    page.fill('#o_del','1, 4'); page.wait_for_timeout(200)
    assert len(page.query_selector_all('.fcard.deleted'))==2
    page.screenshot(path=OUT+'remove_pick.png'); print('remove pick OK')
    page.goto(T_URL('split')); page.wait_for_selector('#loading', state='detached')
    page.set_input_files('#picker',[T+'b.pdf']); page.wait_for_selector('.fcard'); page.wait_for_timeout(600)
    page.check('input[value=extract]'); page.query_selector_all('.fcard.pick')[0].click(); page.query_selector_all('.fcard.pick')[3].click()
    assert page.input_value('#o_ranges')=='1, 4'
    p2=run_existing=None
    page.click('#go'); page.wait_for_selector('#resultArea:not(.hidden)'); page.wait_for_function("document.querySelectorAll('#rgrid canvas').length==2", timeout=15000)
    page.screenshot(path=OUT+'split_result.png'); print('split pick OK')
    # 5) organize viewer respects rotation; ZIP result grid
    run(page,'pdf2img',['b.pdf']); page.click('#rgrid .fcard'); page.wait_for_selector('#vCanvas img'); page.keyboard.press('Escape'); print('zip images grid OK')
    run(page,'protect',['a.pdf'],lambda p:(p.fill('#o_p1','x'),p.fill('#o_p2','x'))); page.screenshot(path=OUT+'protect_result.png'); print('protected preview OK')
    b.close()
print('ERRORS:',errs)
