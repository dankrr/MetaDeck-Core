import asyncio, importlib.util, os, sys, tempfile, types, json
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(repo/'py_modules'))
decky=types.SimpleNamespace(logger=types.SimpleNamespace(info=lambda *_:None))
sys.modules['decky']=decky
sys.modules['helpers']=types.SimpleNamespace(get_ssl_context=lambda:None)
spec=importlib.util.spec_from_file_location('core',repo/'main.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
async def run():
 with tempfile.TemporaryDirectory() as d:
  decky.DECKY_PLUGIN_SETTINGS_DIR=d;decky.DECKY_PLUGIN_RUNTIME_DIR=d
  p=m.Plugin()
  await p._main()
  assert not hasattr(p,'heroic_gog_data')
  assert not hasattr(p,'nsl_egs_data')
  assert not hasattr(p,'xenia_get_all_achievements_game')
  assert await p.start_read_config()==0
  assert await p.start_write_config(1)
  await p.write_config(0,'{"modules":{"achievements":{"providers":{"ra":{"api_key":"synthetic"}}}}}')
  assert os.stat(Path(d)/'settings.json').st_mode&0o777==0o600
  n=await p.start_read_config(20);buf=''.join([await p.read_config(i) for i in range(n)])
  assert 'synthetic' in buf
  assert await p.start_write_cache(1);await p.write_cache(0,'{"lastScan":{"modules":[]}}')
  n=await p.start_read_cache(10);buf=''.join([await p.read_cache(i) for i in range(n)])
  assert 'lastScan' in buf
  # No preexisting cache, create a durable metadata-only journal then simulate process state reset.
  os.unlink(Path(d)/'cache.json')
  await p.begin_metadata_checkpoint('scan-1','full')
  await p.checkpoint_plan('scan-1',[1,2,3],True)
  await p.checkpoint_results('scan-1',[{'appId':1,'matched':True,'fingerprint':'abc','checkedAt':100,'hasCache':True,'data':{'title':'Game'},'provider':'steam'}])
  assert os.stat(Path(d)/'metadata-resume.sqlite').st_mode&0o777==0o600
  p=m.Plugin()
  n=await p.start_read_cache(30);dct=json.loads(''.join([await p.read_cache(i) for i in range(n)]))
  assert dct['metadataCheckpoint']['selected']==[1,2,3]
  assert dct['metadataCheckpoint']['completed'][0]['appId']==1
  assert dct['modules']['metadata']['data']['1']['title']=='Game'
  assert 'achievements' not in dct['modules']
  dct.pop('metadataCheckpoint');dct['lastScan']={'startedAt':'scan-1','finishedAt':'done','modules':[]}
  await p.start_write_cache(1);await p.write_cache(0,json.dumps(dct))
  # Simulate failure during atomic update; existing cache survives unchanged.
  before=(Path(d)/'cache.json').read_bytes()
  assert await p.start_write_cache(2)
  await p.write_cache(0,'{"partial":')
  assert (Path(d)/'cache.json').read_bytes()==before
  try: await p.write_cache(1,'invalid}')
  except json.JSONDecodeError: pass
  else: raise AssertionError("invalid JSON should fail")
  assert (Path(d)/'cache.json').read_bytes()==before
  # Completed cache wins over a leftover journal.
  n=await p.start_read_cache(30);dct=json.loads(''.join([await p.read_cache(i) for i in range(n)]))
  assert 'metadataCheckpoint' not in dct
  await p.begin_metadata_checkpoint('scan-2','quick')
  await p.checkpoint_plan('scan-2',[2],True)
  await p.finish_metadata_checkpoint('scan-2')
  assert not (Path(d)/'metadata-resume.sqlite').exists()
  print('PASS: missing cache, durable checkpoint recovery, atomic cache interruption, stale journal cleanup')

 print('PASS: lean backend startup, private config, chunked settings/cache roundtrip, no launcher/trophy RPCs.')
asyncio.run(run())
