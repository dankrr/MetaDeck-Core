import json
import os
import decky # type: ignore
import pycdlib # type: ignore
import subprocess
import xmltodict # type: ignore
import urllib.request
import socket
import zipfile
import ssl
import struct
import mmap
import re
import logging
import math
from helpers import get_ssl_context # type: ignore

logging.basicConfig(
	filename="/tmp/metadeck.log",
	format='[MetaDeck] %(asctime)s %(levelname)s %(message)s',
	filemode='w+',
	force=True
)
logger = logging.getLogger()
logger.setLevel(logging.DEBUG)  # can be changed to logging.DEBUG for debugging issues

SFO_MAGIC = b"\x00\x50\x53\x46" # PSF

GDFX_MAGIC = b"MICROSOFT*XBOX*MEDIA"
SECTOR_SIZE = 2048
BASE_SECTOR = 0x20

class Plugin:

	config_buffer: str = ""
	config_chunks: int = 0
	config_packet_size: int = 1000

	async def start_read_config(self, packet_size = 1000) -> int:
		if Plugin.config_chunks != 0:
			return -1

		Plugin.config_buffer = ""
		Plugin.config_chunks = 0
		Plugin.config_packet_size = packet_size

		path = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json")
		if not os.path.isfile(path):
			return 0

		with open(path, "r") as f:
			config = json.load(f)
			Plugin.config_buffer = json.dumps(config)
			Plugin.config_chunks = math.ceil(len(Plugin.config_buffer) / float(Plugin.config_packet_size))
			return Plugin.config_chunks

	async def read_config(self, chunk) -> str:
		if chunk < Plugin.config_chunks - 1:
			return Plugin.config_buffer[chunk * Plugin.config_packet_size : (chunk + 1) * Plugin.config_packet_size]
		else:
			Plugin.config_chunks = 0
			config = Plugin.config_buffer[chunk * Plugin.config_packet_size :]
			Plugin.config_buffer = ""
			return config

	async def start_write_config(self, chunks) -> bool:
		if Plugin.config_chunks != 0:
			return False

		Plugin.config_buffer = ""
		Plugin.config_chunks = chunks
		return True

	async def write_config(self, chunk, data) -> None:
		Plugin.config_buffer += data
		if chunk >= Plugin.config_chunks - 1:
			Plugin.config_chunks = 0
			config = json.loads(Plugin.config_buffer)
			Plugin.config_buffer = ""
			with open(os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json"), "w", opener=lambda path, flags: os.open(path, flags, 0o600)) as f:
				json.dump(config, f, indent="\t")

	cache_buffer: str = ""
	cache_chunks: int = 0
	cache_packet_size: int = 1000

	async def start_read_cache(self, packet_size = 1000) -> int:
		if Plugin.cache_chunks != 0:
			return -1

		Plugin.cache_buffer = ""
		Plugin.cache_chunks = 0
		Plugin.cache_packet_size = packet_size

		path = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "cache.json")
		if not os.path.isfile(path):
			return 0

		with open(path, "r") as f:
			cache = json.load(f)
			Plugin.cache_buffer = json.dumps(cache)
			Plugin.cache_chunks = math.ceil(len(Plugin.cache_buffer) / float(Plugin.cache_packet_size))
			return Plugin.cache_chunks

	async def read_cache(self, chunk) -> str:
		if chunk < Plugin.cache_chunks - 1:
			return Plugin.cache_buffer[chunk * Plugin.cache_packet_size : (chunk + 1) * Plugin.cache_packet_size]
		else:
			Plugin.cache_chunks = 0
			cache = Plugin.cache_buffer[chunk * Plugin.cache_packet_size :]
			Plugin.cache_buffer = ""
			return cache

	async def start_write_cache(self, chunks) -> bool:
		if Plugin.cache_chunks != 0:
			return False

		Plugin.cache_buffer = ""
		Plugin.cache_chunks = chunks
		return True

	async def write_cache(self, chunk, data) -> None:
		Plugin.cache_buffer += data
		if chunk >= Plugin.cache_chunks - 1:
			Plugin.cache_chunks = 0
			cache = json.loads(Plugin.cache_buffer)
			Plugin.cache_buffer = ""
			with open(os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "cache.json"), "w") as f:
				json.dump(cache, f, indent="\t")

	async def file_size(self, path: str) -> int:
		if os.path.exists(path):
			return os.path.getsize(path)
		else:
			return 0

	async def file_date(self, path: str) -> int:
		if os.path.exists(path):
			return int(os.path.getctime(path))
		else:
			return 0

	# REF: https://github.com/justin-delano/PlayniteAchievements/blob/24b1bcab770277a645ef93f52795823739e0ae0e/source/Providers/RPCS3/Rpcs3TrpArchiveReader.cs#L46
	# https://www.psdevwiki.com/ps4/Trophy00.trp

	

	async def rpcs3_get_titleid(self, rom_path: str) -> str | None:
		path = rom_path + "/PARAM.SFO"
		if not os.path.isfile(path):
			return None

		with open(path, 'rb') as file:
			sfo_bytes = file.read()
			if sfo_bytes[0:4] != SFO_MAGIC:
				return None

			key_table_start, data_table_start, tables_entries = struct.unpack_from("<III", sfo_bytes, 8)

			# Loop through keys to find TITLE_ID
			title_id_index = -1
			index = 0
			start = key_table_start
			while index < tables_entries:
				end = start
				while end < len(sfo_bytes) and sfo_bytes[end] != 0:
					end += 1
				key = sfo_bytes[start:end].decode('utf-8', errors="ignore")
				if key == "TITLE_ID":
					title_id_index = index
					break
				index += 1
				start = end + 1

			if title_id_index == -1:
				return None

			# Retrieve the data offset inside index
			title_id_index_table_offset = 20 + (title_id_index * 16)
			_, data_fmt, _, _, data_offset = struct.unpack_from("<HHIII", sfo_bytes, title_id_index_table_offset)
			if data_fmt != 516: # Assert for utf-8 b'\x04\x02'
				return None

			# Find the entry inside data to retrieve the value
			title_id_data_table_offset = data_table_start + data_offset
			start = title_id_data_table_offset
			end = start
			while end < len(sfo_bytes) and sfo_bytes[end] != 0:
				end += 1
			return sfo_bytes[start:end].decode('utf-8', errors="ignore")

	
	
	

	

	async def shadps4_get_titleid(self, shortcut_path: str) -> str | None:
		if not os.path.isfile(shortcut_path):
			return None

		with open(shortcut_path, 'r') as file:
			match = re.search(r'\/home\/deck\/.+\/(.+)\/eboot\.bin', file.read())
			if match is not None:
				return match.group(1)

		return None

	# https://github.com/seregonwar/PkgToolBox/blob/cd6827050c4922908882cedaf18dd560602f4ce5/Utilities/Trophy/ESMFDecrypter.py#L28

	# trophy_id used for decryption/validation only, trp_path should already point to the correct trophy_id file

	
	

	

	# REF: https://github.com/gunCannoli/steam-cartridges/blob/523b950cb630d150127a8aafde63f027facd6d1a/backend/vita3k_trophies.lua#L10-L12

	# Inspired by https://github.com/valters-tomsons/PS2-Game-Title-Finder/tree/master
	# Retrieves .iso and .bin
	async def pcsx2_get_titleid(self, rom_path: str) -> str | None:
		if not os.path.isfile(rom_path):
			return None

		if rom_path.endswith(".iso"):
			ps2_regions = [
				'ES',
				'US',
				'PS',
				'PM'
			]
			ps2_licenses = [
				'SL',
				'SC'
			]
			with open(rom_path, 'rb') as file:
				iso = pycdlib.PyCdlib()
				iso.open_fp(file)
				for child in iso.list_children(iso_path='/'):
					if child is None:
						continue
					if child.is_file():
						name = child.file_identifier().decode('utf-8')
						for lic in ps2_licenses:
							for reg in ps2_regions:
								if name.startswith(lic + reg):
									return name.split(";", 2)[0].replace('_', '').replace('.', '')
		elif rom_path.endswith(".bin"):
			with open(rom_path, 'rb') as file:
				mm = mmap.mmap(file.fileno(), 0, prot=mmap.PROT_READ)
				match = re.search(b"BOOT2 = cdrom0:", mm)
				if match is not None:
					return mm[match.end()+1:match.end()+12].decode('ascii').replace('_', '').replace('.', '')
		
		return None

	async def dolphin_get_id6(self, rom_path: str) -> str | None:
		if not os.path.isfile(rom_path):
			return None

		cmd = [
			os.path.join(decky.DECKY_PLUGIN_DIR, "py_modules", "bin", "wit"),
			"id6",
			rom_path
		]
		result = subprocess.run(
			cmd,
			capture_output=True,
			text=True,
			check=True
		)

		return result.stdout.strip()

	async def cemu_get_gameserial(self, rom_path: str) -> str | None:
		if not os.path.isfile(rom_path):
			return None

		# If the rom is WUD it's already unencrypted,
		# otherwise we need to use our tool
		# The game serial is in the first 10 bytes
		if(rom_path.endswith('.wud')):
			with open(rom_path, 'rb') as file:
				return file.read(10).decode('ascii')
		elif(rom_path.endswith('.wux')):
			# This is a modified version of WudCompress.exe which only reads and decompresses the first 10 bytes instead of the whole file,
			# just to read the game serial
			cmd = [
				os.path.join(decky.HOME, ".local/share/Steam/steamapps/common/Proton - Experimental/files/bin/wine"),
				os.path.join(decky.DECKY_PLUGIN_DIR, "py_modules", "bin", "WudCompress.exe"),
				rom_path
			]
			result = subprocess.run(
				cmd,
				capture_output=True,
				text=True,
				check=True
			)

			return result.stdout.strip()

	async def ryujinx_check_prod_keys(self) -> bool:
		if os.path.isfile(os.path.join(decky.HOME, "Emulation/bios/ryujinx/keys/prod.keys")):
			cmd = [
				'ln',
				'-sf',
				os.path.join(decky.HOME, "Emulation/bios/ryujinx/keys/prod.keys"),
				os.path.join(decky.DECKY_PLUGIN_DIR, "py_modules", "bin", "NX.Game.Info", "prod.keys")
			]
			subprocess.run(
				cmd,
				check=True
			)

			return True
		else:
			return False
	
	async def ryujinx_get_titleid(self, rom_path: str) -> str | None:
		if not os.path.isfile(rom_path):
			return None

		# Setting working dir to find for prod.keys
		cmd = [
			os.path.join(decky.HOME, ".local/share/Steam/steamapps/common/Proton - Experimental/files/bin/wine"),
			"./nxgameinfo_cli.exe",
			rom_path
		]
		result = subprocess.run(
			cmd,
			cwd=os.path.join(decky.DECKY_PLUGIN_DIR, "py_modules", "bin", "NX.Game.Info"),
			capture_output=True,
			text=True,
			check=True,
			encoding='iso-8859-1'
		)

		lines = result.stdout.strip().split('\n')
		for line in lines:
			if 'Title ID:' in line and not 'Base Title ID:' in line:
				return line.split('Title ID:')[1].strip().upper()

		return None

	# https://github.com/Xriuk/Emuchievements/blob/f35826e78c095c843597a228859d2a1e5fa2dbc1/src/py/main.py#L453-L552
	def xenia_get_defaultxex(self, iso_path: str) -> bytes | None:
		with open(iso_path, "rb") as f:
			# https://github.com/xenia-manager/xenia-manager/blob/7704851bec096371e18d1394ed98f166469193db/source/XeniaManager.Core/Models/Files/Iso/IsoSectorReader.cs#L29
			header_offset = None
			base_sector = None
			root_sector = None
			root_size = None
			sectors = [
				BASE_SECTOR,	# XDKI
				0x30620, 		# XGD1
				0x4120,			# XGD3
				0x1FB40,		# XGD2
			]
			for sector in sectors:
				try:
					header_offset = sector * SECTOR_SIZE

					# Read root directory sector and size from GDFX header
					f.seek(header_offset)
					magic, root_sector, root_size = struct.unpack("<20sII", f.read(28))
					if magic == GDFX_MAGIC:
						base_sector = sector - BASE_SECTOR
						break

					f.seek(header_offset + SECTOR_SIZE - 20)
					tailMagic = struct.unpack("<20s", f.read(20))
					if tailMagic == GDFX_MAGIC:
						base_sector = sector - BASE_SECTOR
						break

					header_offset = None

				except:
					continue
			if header_offset is None:
				raise ValueError("Not a valid Xbox 360 GDFX ISO image.")

			# Parse directory entries looking for default.xex
			f.seek((base_sector + root_sector) * SECTOR_SIZE) # type: ignore
			dir_data = f.read(root_size)
			
			pos = 0
			while pos < len(dir_data):
				# Read entry header
				if pos + 14 > len(dir_data):
					break

				_, _, sector, size, _, name_len = struct.unpack("<HHIIBB", dir_data[pos:pos+14])
				if name_len == 0:
					break
					
				name = dir_data[pos+14 : pos+14+name_len].decode("ascii", errors="ignore")
				
				if name.lower() == "default.xex":
					f.seek((base_sector + sector) * SECTOR_SIZE) # type: ignore
					return f.read(size)
				
				# Entry size padded to 4-byte boundary
				entry_size = (14 + name_len + 3) & ~3
				pos += entry_size
		
		return None

	# headers_predicate receives (xex_bytes, key, value) and if returns not None it will be the returned result
	def xenia_parse_xex(self, xex_bytes: bytes, headers_predicate):
		if len(xex_bytes) < 24 or xex_bytes[:4] != b"XEX2":
			raise ValueError("Not a valid XEX2 file.")

		# Read optional header count (Big-Endian)
		opt_header_count = struct.unpack(">I", xex_bytes[20:24])[0]
		
		pos = 24
		for _ in range(opt_header_count):
			if pos + 8 > len(xex_bytes):
				break
				
			key, value = struct.unpack(">II", xex_bytes[pos:pos+8])
			pos += 8

			result = headers_predicate(xex_bytes, key, value)
			if not result is None:
				return result
			
		return None
	
	async def xenia_get_titleid(self, iso_path: str) -> str | None:
		def titleid_filter(xex_bytes, key, value):
			# 0x00040006 = Execution ID, 06 x 4 = 24 bytes
			if key == 0x00040006:
				# Value stores the absolute offset to the execution info block
				# Title ID is located 12 bytes into Execution Info (4 bytes long)
				title_id_bytes = xex_bytes[value + 12 : value + 16]
				return title_id_bytes.hex().upper()
			else:
				return None

		xex_bytes = Plugin.xenia_get_defaultxex(self, iso_path)
		if xex_bytes is None:
			return None
		return Plugin.xenia_parse_xex(self, xex_bytes, titleid_filter)

	# entry_namespace:
	# 1 Metadata (check id = 1480672072 / XACH)
	# 2 Image
	# 3 String Tables (localization)

	# entry_predicate receives (xdbf_bytes, entry_namespace, entry_id, entry_offset, entry_size) and if returns not None it will be added to the returned result list
	# entry_offset: offset by start_pos

	# entry_namespace:
	# 1 Achievement
	# 2 Image
	# 3 Setting
	# 4 Title
	# 5 String
	# 6 Achievement Security (created by GFWL for offline unlocked achievements?)
	#   Avatar Award (360 only, this is only stored with in the PEC)

	# Also doubles as xenia_get_all_achievements_user(?)

	xenia = {} # title_id: { icon_id: base 64 url }

	gametdb = {} # filename: { id: { game } }

	async def gametdb_get_db(self, url: str) -> None:
		# Support WaybackMachine
		if 'https://www.gametdb.com/' not in url or not url.endswith('.zip'):
			return

		result = {}

		timeout_backup = socket.getdefaulttimeout()
		filename = url.split('/')[-1] # aaatdb.zip
		ssl_backup = ssl._create_default_https_context

		try:
			socket.setdefaulttimeout(30)
			ssl._create_default_https_context = get_ssl_context

			temp_filename = urllib.request.urlretrieve(url)[0]

			with zipfile.ZipFile(temp_filename, 'r') as zip_ref:
				xml_bytes = zip_ref.read(filename.replace('.zip', '.xml'))
				datafile = xmltodict.parse(xml_bytes, encoding='utf-8', force_list=['locale', 'control'])['datafile'] # type: ignore
				for game in datafile['game']:
					if not 'id' in game:
						continue

					# Ignore "empty" entries
					if not 'developer' in game and not 'publisher' in game and not ('date' in game and '@year' in game['date'] and not (game['date']['@year'] is None) and game['date']['@year'] != "" and '@month' in game['date'] and not (game['date']['@month'] is None) and game['date']['@month'] != "" and '@day' in game['date'] and not (game['date']['@day'] is None) and game['date']['@day'] != "") and not 'locale' in game:
						continue

					locales = {}
					if 'locale' in game:
						for locale in game['locale']:
							if not '@lang' in locale:
								continue

							locales[locale['@lang']] = {
								'title': locale['title'].strip() if 'title' in locale and not (locale['title'] is None) and locale['title'] != "" else None,
								'synopsis': locale['synopsis'].strip() if 'synopsis' in locale and not (locale['synopsis'] is None) and locale['synopsis'] != "" else None
							}
						
					controls = []
					if 'input' in game and 'control' in game['input']:
						for control in game['input']['control']:
							if '@type' in control:
								controls.append({
									'type': control['@type'].strip(),
									'required': control['@required'].strip() == 'true' if '@required' in control else None
								})

					result[game['id'].strip()] = {
						'id': game['id'].strip(),
						'name': game['@name'].strip(),
						'developer': game['developer'] if 'developer' in game else None,
						'publisher': game['publisher'] if 'publisher' in game else None,
						'date': game['date']['@year'].strip() + "-" + game['date']['@month'].strip().rjust(2, '0') + "-" + game['date']['@day'].strip().rjust(2, '0') if 'date' in game and '@year' in game['date'] and not (game['date']['@year'] is None) and game['date']['@year'] != "" and '@month' in game['date'] and not (game['date']['@month'] is None) and game['date']['@month'] != "" and '@day' in game['date'] and not (game['date']['@day'] is None) and game['date']['@day'] != "" else None,
						'locales': locales if len(locales) > 0 else None,
						'wi-fi-players': int(game['wi-fi']['@players']) if 'wi-fi' in game and '@players' in game['wi-fi'] and game['wi-fi']['@players'] != '' else None,
						'local-players': int(game['input']['@players']) if 'input' in game and '@players' in game['input'] and game['input']['@players'] != '' else None,
						'controls': controls if len(controls) > 0 else None
					}

			Plugin.gametdb[filename] = result
		finally:
			ssl._create_default_https_context = ssl_backup
			socket.setdefaulttimeout(timeout_backup)

	async def gametdb_get_entry(self, url: str, id: str) -> str | None:
		filename = url.split('/')[-1] # aaatdb.zip
		if not filename in Plugin.gametdb or not id in Plugin.gametdb[filename]:
			return None
		else:
			return json.dumps(Plugin.gametdb[filename][id])

	titledb = {} # language: { id: { game } }

	async def titledb_get_language(self, language: str) -> None:
		if language in Plugin.titledb:
			return

		result = {}

		url = "https://raw.githubusercontent.com/blawar/titledb/refs/heads/master/" + language + ".json"
			
		ssl_backup = ssl._create_default_https_context

		try:
			ssl._create_default_https_context = get_ssl_context

			temp_filename = urllib.request.urlretrieve(url)[0]

			with open(temp_filename, "r", encoding="utf-8") as f:
				data = json.load(f)
				for entry in data:
					if not "id" in data[entry]:
						continue
						
					result[data[entry]["id"]] = {
						"id": data[entry]["id"],
						"name": data[entry]["name"],
						"description": data[entry]["description"] if "description" in data[entry] and data[entry]["description"] != "" else None,
						"intro": data[entry]["intro"] if "intro" in data[entry] and data[entry]["intro"] != "" else None,
						"developer": data[entry]["developer"] if "developer" in data[entry] and data[entry]["developer"] != "" else None,
						"publisher": data[entry]["publisher"] if "publisher" in data[entry] and data[entry]["publisher"] != "" else None,
						"releaseDate": data[entry]["releaseDate"] if "releaseDate" in data[entry] else None,
						"numberOfPlayers": data[entry]["numberOfPlayers"] if "numberOfPlayers" in data[entry] else None,
						"size": data[entry]["size"] if "size" in data[entry] else None
					}
		except Exception as e:
			raise Exception(repr(e))
		finally:
			ssl._create_default_https_context = ssl_backup

		Plugin.titledb[language] = result

	async def titledb_get_entry(self, language: str, id: str) -> str | None:
		if not language in Plugin.titledb or not id in Plugin.titledb[language]:
			return None
		else:
			return json.dumps(Plugin.titledb[language][id])

	async def hash(self, path: str) -> str | None:
		logger.debug(f"Hashing ROM: {path}")
		try:
			# Fix PyInstaller Library Issue as Per: https://github.com/xXJSONDeruloXx/Decky-Framegen/
			clean_env = os.environ.copy()
			clean_env["LD_LIBRARY_PATH"] = ""

			hash_bin = os.path.join(decky.DECKY_PLUGIN_DIR, "py_modules", "bin", "hash")

			cmd = [hash_bin, path]

			result = subprocess.run(
				cmd,
				env=clean_env,
				capture_output=True,
				text=True,
				check=True
			)
			hash_result = result.stdout.strip()
			logger.debug(f"Hash result for {path}: {hash_result}")
			return hash_result
		except subprocess.CalledProcessError as e:
			logger.error(f"Error hashing ROM {path}: exit {e.returncode}, stderr: {e.stderr.strip()}")
		except Exception as e:
			logger.error(f"Error hashing ROM {path}: {e}")
			raise

		return None

	async def _main(self) -> None:
		decky.logger.info("Starting MetaDeck")

	async def _unload(self) -> None:
		decky.logger.info("Stopping MetaDeck")

	# await Plugin.commit(self)
	async def _migration(self):
		decky.migrate_settings(
			os.path.join(decky.DECKY_HOME, "settings", "metadeck.json"))
		if os.path.exists(os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "metadeck.json")):
			os.rename(os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "metadeck.json"),
					os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json"))