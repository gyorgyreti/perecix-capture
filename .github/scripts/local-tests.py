"""Run isolated Capture checks. Only timings, counts and source IDs may leave the machine."""
import os, sys, json, subprocess as sp, time, threading, re, hashlib, shutil
from pathlib import Path

platform, revision, key, folder, mode, shell = sys.argv[1:]
out = Path(folder).resolve()
run = os.getenv('CAPTURE_RUN', revision[:8] + '-' + str(int(time.time())))
if not re.fullmatch('[a-zA-Z0-9_-]{1,48}', run):
    raise ValueError('Bad run ID')
root = Path.cwd()
status = out.parent / 'progress.json'
relay = os.getenv('CAPTURE_MONITOR_REPO')
data = dict(mode=mode,run=run, sha=revision, platform=platform, start=time.time(), steps=[], state='running')
done = threading.Event()
changed = threading.Event()
def save():
    data['updated'] = time.time()
    tmp = status.with_suffix('.tmp')
    tmp.write_text(json.dumps(data), encoding='utf8')
    tmp.replace(status)
    changed.set()

def publish():
    while True:
        changed.wait(15)
        changed.clear()
        last = done.is_set()
        try:
            snap = json.loads(status.read_text(encoding='utf8'))
            snap['seen'] = time.time()
            sp.run(['gh','variable','set','CAPTURE_LIVE_'+platform.upper(),'-R',relay],
                   input=json.dumps(snap), text=True, timeout=12, check=True, stdout=sp.DEVNULL)
        except Exception as error:
            print('Telemetry unavailable:', type(error).__name__, flush=True)
        if last:
            return

save()
sender = threading.Thread(target=publish, daemon=True)
if relay:
    sender.start()
else:
    def heartbeat():
        while not done.wait(12):
            status.touch(exist_ok=True)
    threading.Thread(target=heartbeat, daemon=True).start()

def execute(name, args, cwd=root):
    item = dict(id=name, start=time.time())
    data['steps'].append(item)
    save()
    print('START', name, time.strftime('%FT%TZ', time.gmtime()), flush=True)
    env = os.environ.copy()
    for var in ['GH_TOKEN','GITHUB_TOKEN','CAPTURE_MONITOR_REPO','MAC_CERTIFICATE','MAC_CERTIFICATE_PASSWORD']:
        env.pop(var, None)
    if name.startswith('cargo') or name == 'driver':
        env['CARGO_PROFILE_DEV_DEBUG']='0'
        env['CARGO_PROFILE_TEST_DEBUG']='0'
    with (out / (name+'.log')).open('wb') as log:
        proc = sp.Popen(args, cwd=cwd, env=env, stdout=sp.PIPE, stderr=sp.STDOUT)
        count = passed = checks = shown = 0
        last = 0
        for line in proc.stdout:
            log.write(line)
            log.flush()
            text = line.decode(errors='replace').strip()
            if text.startswith(('Compiling ', 'Checking ')):
                count += 1
                item['units'] = count
            match = re.match(r'(?:test result: ok\. |# pass |ℹ pass )(\d+)',text)
            if match:
                passed += int(match[1])
                item['passed'] = passed
            if re.match(r'(?:test .* \.\.\. ok$|ok: |✔ )', text):
                checks += 1
            if time.time()-last > 3:
                save()
                if checks != shown:
                    # Perecix Deploy shows the percentage from these lines.
                    print('PROGRESS', name, checks, flush=True)
                    shown = checks
                last = time.time()
        item.update(end=time.time(), code=proc.wait())
    save()
    if not item['code']:
        print('PROGRESS', name, checks+1, flush=True)
    print('END',name,round(item['end']-item['start'],2),item['code'],flush=True)
    if item['code']:
        print((out/(name+'.log')).read_text(encoding='utf8', errors='replace')[-1600:])
        raise SystemExit(item['code'])

try:
    app = root/'app'
    npm = shutil.which('npm.cmd' if os.name=='nt' else 'npm')
    execute('check',[npm,'run','check'],app)
    execute('unit',['node','--import','./test/resolve.mjs','--test','test/*.test.ts'],app)
    execute('handoff',['node','--test','.github/scripts/receive.test.mjs'])
    execute('web',[npm,'run','build'],app)
    target = ['--target','x86_64-apple-darwin'] if platform=='mac' else []
    suffix = '.exe' if platform=='windows' else ''
    debug = root/'target'/Path(*target[1:])/'debug'
    execute('cargo-test',['cargo','test','--locked','--workspace','--features','perecix-capture/drive,tauri/custom-protocol',*target])
    execute('driver',['cargo','build','--locked','-p','perecix-capture','--features','drive,tauri/custom-protocol',*target])
    execute('cargo-record',['cargo','build','--locked','-p','capture-video','--example','record',*target])
    driver = debug/('perecix-capture'+suffix)
    shots=out/'samples'
    shots.mkdir(exist_ok=True)
    execute('sample',[sys.executable,'-u','app/test/drive.py',str(driver),str(shots)])
    data['screens']=len(list(shots.glob('*.png')))
    files={}
    for source,name in [(driver,'drive'+suffix),(debug/'examples'/('record'+suffix),'record'+suffix)]:
        shutil.copyfile(source,out/name)
        files[name]=hashlib.sha256((out/name).read_bytes()).hexdigest()
    (out/'checks.json').write_text(json.dumps(dict(key=key,commit=revision,platform=platform,files=files)),encoding='utf8')
    stage = [shell,'.github/scripts/stage-local.sh',platform,revision,key,out.as_posix()]
    if mode != '--tests-only':
        execute('installer',stage+['installer'])
    if mode == '--hand':
        execute('upload',stage+['upload'])
    data['state']='success'
finally:
    if data['state']!='success':
        data['state']='failure'
    data['end']=time.time()
    save()
    done.set()
    if relay:
        changed.set()
        sender.join(26)
    print(json.dumps(data), flush=True)
