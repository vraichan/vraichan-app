import subprocess as S,re,time,os,sys
A=os.environ['A'];os.makedirs('images',exist_ok=True)
def ad(*a): return S.run(['adb',*a],capture_output=True).stdout
def sh(c): return ad('shell',c).decode(errors='ignore')
n=0
def photo(t):
    global n;n+=1;open(f'images/{n:02}-{t}-a{A}.png','wb').write(ad('exec-out','screencap','-p'))
def arbre():
    sh('uiautomator dump /sdcard/u.xml');return sh('cat /sdcard/u.xml')
def trouve(t,x=None):
    for m in re.finditer(r'<node [^>]*?>',x or arbre()):
        g=m.group(0)
        if re.search(r'(text|content-desc|resource-id|hint)="(?!Preview|Aper)[^"]*'+t+'[^"]*"',g):
            b=list(map(int,re.search(r'bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"',g).groups()))
            if b[3]-b[1]>8: return (b[0]+b[2])//2,(b[1]+b[3])//2
def tape(t,essais=9,defile=True):
    for i in range(essais):
        p=trouve(t)
        if p and 150<p[1]<2060: sh(f'input tap {p[0]} {p[1]}');time.sleep(2);print('tape',t,p,flush=True);return
        if defile: sh('input swipe 540 1500 540 900 400')
        time.sleep(1.5)
    photo('introuvable');print(arbre()[:6000]);sys.exit('introuvable : '+t)
ad('push','docs/icon-512.png' if os.path.exists('docs/icon-512.png') else IMG if (IMG:=S.run("find . -name '*.png' -size +3k | head -1",shell=True,capture_output=True,text=True).stdout.strip()) else '', '/sdcard/Download/preuve.png')
sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/preuve.png')
print(ad('install','app/build/outputs/apk/release/app-release.apk'))
sh('am start -W -n com.vraichan.app/.MainActivity');time.sleep(30);photo('accueil')
tape('Paiement',defile=False);time.sleep(2);photo('paiement')
def ecris(i,v): tape(i);sh(f'input text {v}');sh('input keyevent 111');time.sleep(1)
ecris('pv-nom','Essai');ecris('pv-ref','CMD-1');ecris('pv-montant','5000')
tape('pv-photo');time.sleep(4);photo('choix')
if not trouve('preuve.png'):
    p=trouve('Show roots|Afficher');p and sh(f'input tap {p[0]} {p[1]}');time.sleep(2);p=trouve('Downloads');p and sh(f'input tap {p[0]} {p[1]}');time.sleep(3)
tape('preuve.png');time.sleep(3);photo('choisi')
tape('pv-partager|jointe');time.sleep(4);photo('partage')
d=sh('dumpsys activity activities');h=[l.strip() for l in d.splitlines() if 'SEND' in l or 'CHOOSER' in l or 'mResumedActivity' in l or 'topResumedActivity' in l]
print('\n'.join(h[:8]));print(ad('logcat','-d','-s','AndroidRuntime:E').decode()[-1500:])
sys.exit(0 if any('CHOOSER' in l or 'Chooser' in l or 'SEND' in l for l in h) else 'pas de fenêtre d’envoi')
