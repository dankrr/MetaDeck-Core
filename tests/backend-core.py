import asyncio, importlib.util, os, sys, tempfile, types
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
 print('PASS: lean backend startup, private config, chunked settings/cache roundtrip, no launcher/trophy RPCs.')
asyncio.run(run())
