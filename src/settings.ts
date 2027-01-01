import {MetaDeckState} from "./MetaDeckState";
import Logger from "./logger";
import {systemClock} from "./System";
import {call} from "@decky/api";
import {ModuleCaches, ModuleConfigs} from "./modules/Module";
import {merge} from "lodash-es";
import { Mutex } from "async-mutex";
import type { ResolverConfigs, ResolverCaches } from "./resolvers/Resolver";
import { version } from "@decky/pkg";
import type { EntryData } from "./Interfaces";
import type { SteamAppAchievement } from "./SteamTypes";
import { sleep } from "@decky/ui";

export type ConfigData = {
	version: string; // Plugin version
	excluded_apps: number[];
	modules: ModuleConfigs;
	resolvers: ResolverConfigs;
}

import type { ScanReport, MetadataScanState, MetadataCheckpoint } from "./scanReport";

export type CacheData = {
	lastScan?: ScanReport;
	metadataScan?: MetadataScanState;
	metadataCheckpoint?: MetadataCheckpoint;
	version: string; // Plugin version
	modules: ModuleCaches;
	resolvers: ResolverCaches;
}

// Prune only old integration branches; preserve all valid provider settings and data.
function pruneRemovedIntegrations(data: ConfigData | CacheData, defaults: ConfigData | CacheData) {
	const current = data as any;
	const allowed = defaults as any;
	for (const key of Object.keys(current.modules)) {
		if (!(key in allowed.modules)) { delete current.modules[key]; continue; }
		const mod = current.modules[key], providers = allowed.modules[key].providers;
		for (const provider of Object.keys(mod.providers)) {
			if (!(provider in providers)) delete mod.providers[provider];
		}
		for (const app of Object.keys(mod.providers_overrides ?? {})) {
			if (!(mod.providers_overrides[app] in providers)) delete mod.providers_overrides[app];
		}
		for (const app of Object.keys(mod.data_providers ?? {})) {
			if (!(mod.data_providers[app] in providers)) {
				delete mod.data_providers[app];
				delete mod.data[app];
			}
		}
	}
	for (const key of Object.keys(current.resolvers)) if (!(key in allowed.resolvers)) delete current.resolvers[key];
}

export class Settings
{
	private readonly state: MetaDeckState;
	private readonly logger: Logger;

	private readonly packet_size: number = 8000; // chars
	private readonly cache_packet_size: number = 64000; // chars

	static readonly defaultConfig: ConfigData = {
		version: version,
		excluded_apps: [],
		modules: {
			metadata: {
				enabled: true,
				type_override: true,
				descriptions: true,
				release_date: true,
				associations: true,
				categories: true,
				markdown: true,
				title_header: true,
				rating: true,
				install_size: true,
				install_date: true,
				excluded_apps: [],
				providers_overrides: {},
				providers: {
					dbox: {
						enabled: true,
						excluded_apps: [],
						language: null,
						resolvers: {
							xenia_marketplace: {
								enabled: true
							}
						}
					},
					serialstation: {
						enabled: true,
						excluded_apps: [],
						language: null,
						resolvers: {
							rpcs3: {
								enabled: true
							},
							shadps4: {
								enabled: true
							}
						}
					},
					titledb: {
						enabled: true,
						excluded_apps: [],
						language: null,
						resolvers: {
							ryujinx_titleid: {
								enabled: true
							}
						}
					},
					gametdb: {
						enabled: true,
						excluded_apps: [],
						language: null,
						resolvers: {
							dolphin: {
								enabled: true
							},
							cemu: {
								enabled: true
							},
							ryujinx_serial: {
								enabled: true
							},
							rpcs3: {
								enabled: true
							}
						}
					},
					steam: {
						enabled: true,
						fuzziness: 5,
						overrides: {},
						language: null,
						excluded_apps: [],
						resolvers: {}
					},
					lizardbyte: {
						enabled: true,
						fuzziness: 5,
						overrides: {},
						excluded_apps: [],
						resolvers: {}
					},
					rawg: {
						enabled: true,
						fuzziness: 5,
						overrides: {},
						api_key: '',
						excluded_apps: [],
						resolvers: {}
					},
					ra: {
						enabled: true,
						excluded_apps: [],
						resolvers: {}
					},
					flathub: {
						enabled: true,
						excluded_apps: [],
						language: null,
						resolvers: {
							flatpak: {
								enabled: true
							}
						}
					},
					emulationgeneralwiki: {
						enabled: true,
						excluded_apps: [],
						resolvers: {}
					},
				}
			},
			achievements: {
				enabled: true,
				category: true,
				overlay_menu: true,
				dlc_ribbon: true,
				excluded_apps: [],
				providers_overrides: {},
				providers: {
					ra: {
						enabled: true,
						username: '',
						api_key: '',
						points: true,
						achievement_types: true,
						parent_sets: true,
						subsets: true,
						subsets_sets: true,
						excluded_apps: [],
						resolvers: {
							ra: {
								enabled: true
							}
						}
					},
				}
			}
		},
		resolvers: {
			ra: {},
			pcsx2: {},
			rpcs3: {},
			shadps4: {},
			shadps4_npwr: {
				roms_path: '/home/deck/Emulation/roms/ps4'
			},
			xenia: {},
			xenia_marketplace: {},
			dolphin: {},
			cemu: {},
			ryujinx_titleid: {},
			ryujinx_serial: {},
			flatpak: {}
		}
	};

	static readonly defaultCache: CacheData = {
		version: version,
		modules: {
			metadata: {
				data: {},
				data_providers: {},
				providers: {
					steam: {},
					rawg: {},
					gametdb: {},
					lizardbyte: {},
					ra: {},
					titledb: {},
					dbox: {},
					serialstation: {},
					flathub: {},
					emulationgeneralwiki: {},
				}
			},
			achievements: {
				data: {},
				data_providers: {},
				providers: {
					ra: {
						game_info: {}
					},
				}
			}
		},
		resolvers: {
			dolphin: {
				game_id6s: {}
			},
			cemu: {
				game_codes: {}
			},
			ryujinx_titleid: {
				title_ids: {},
				ryujinx_prod_keys: undefined
			},
			// Not used, uses ryujinx_titleid above instead
			ryujinx_serial: {
				title_ids: {},
				ryujinx_prod_keys: undefined
			},
			pcsx2: {
				title_ids: {}
			},
			rpcs3: {
				title_ids: {}
			},
			// Not used, uses shadps4_npwr below instead
			shadps4: {
				title_ids: {}
			},
			shadps4_npwr: {
				title_ids: {}
			},
			// Not used, uses xenia_marketplace below instead
			xenia: {
				title_ids: {}
			},
			xenia_marketplace: {
				title_ids: {},
				product_ids: {}
			},
			ra: {
				hashes: {}
			},
			flatpak: {},
		}
	};

	configData: ConfigData = merge({}, Settings.defaultConfig);
	private readonly configMutex = new Mutex();
	private configRead = false; // To avoid writing before reading
	private configAllowSaving = 0;

	cacheData: CacheData = merge({}, Settings.defaultCache);
	private readonly cacheMutex = new Mutex();
	private cacheRead = false; // To avoid writing before reading
	private cacheAllowSaving = 0;

	constructor(state: MetaDeckState){
		this.state = state;
		this.logger = new Logger("Settings");
	}


	private createProxy<T extends object>(targetObj: T, name: string): T{
		const self: Settings = this;

		const createHandler = <T>(path: string[] = []) => ({
			get: (target: T, key: keyof T): any => {
				if (key == 'isProxy')
					return true;

				if (typeof target[key] === 'object' && target[key] != null){
					return new Proxy(
						target[key],
						createHandler<any>([...path, key as string])
					);
				}

				return target[key];
			},
			set: (target: T, key: keyof T, value: any) =>  {
				self.logger.debug(`Setting ${name} ${[...path, key]}`);

				target[key] = value;

				self.state.notifyUpdate();
				return true;
			},
			deleteProperty: (target: T, key: keyof T) => {
				self.logger.debug(`Deleting ${name} ${[...path, key]}`);

				delete target[key];

				self.state.notifyUpdate();
				return true;
			}
		});

		return new Proxy(targetObj, createHandler<T>() as any);
	}

	public get config(): ConfigData{
		return this.createProxy(this.configData, 'config');
	}

	public get cache(): CacheData{
		return this.createProxy(this.cacheData, 'cache');
	}
	

	public async readSettings(): Promise<void>{
		this.logger.debug("Reading settings...");
		const start = systemClock.getTimeMs();
		await this.readConfig();
		await this.readCache();
		const end = systemClock.getTimeMs();
		this.logger.debug("Read settings in " + (end - start) + "ms");
	}

	public async writeSettings(): Promise<void>{
		this.logger.debug("Writing settings...");
		const start = systemClock.getTimeMs();
		await this.writeConfig();
		await this.writeCache();
		const end = systemClock.getTimeMs();
		this.logger.debug("Wrote settings in " + (end - start) + "ms");
	}


	private async readConfig(): Promise<void>{
		const release = await this.configMutex.acquire();
		try{
			this.logger.debug("Reading config...");
			const start = systemClock.getTimeMs();

			let buffer = "";
			try{
				// If length -1 is returned we are already reading or writing (probably a plugin reload)
				let retry = 0;
				let sleep_ms = 2000;
				let length: number;
				do{
					length = await call<[number], number>("start_read_config", this.packet_size);
					if(length < 0){
						this.logger.debug("Config read/write already in progress, retrying", retry);
						retry++;
						await sleep(sleep_ms);
						sleep_ms *= 2;
					}
				}
				while(length < 0 && retry < 5);
				if(length < 0)
					throw new Error("Could not read config, maximum retries exceeded");

				for (let i = 0; i < length; i++){
					buffer += await call<[number], string>("read_config", i);
				}

			}
			catch(e){
				this.logger.error("Error while reading config", e);
			}

			let savedData: ConfigData = JSON.parse(buffer || "{}");

			savedData.version = version;

			this.configData = merge({}, Settings.defaultConfig, savedData);
			pruneRemovedIntegrations(this.configData, Settings.defaultConfig);
			const end = systemClock.getTimeMs();
			this.logger.debug("Read config in " + (end - start) + "ms");

			this.configRead = true;
		}
		finally{
			release();
		}
	}

	public async writeConfig(): Promise<void>{
		const release = await this.configMutex.acquire();
		try{
			if(!this.configRead || this.configAllowSaving)
				return;

			this.logger.debug("Writing config...");
			const start = systemClock.getTimeMs();

			const buffer = JSON.stringify(this.configData);
			const chunks = Math.ceil(buffer.length / this.packet_size);

			// If false is returned we are already reading or writing (probably a plugin reload)
			let retry = 0;
			let sleep_ms = 2000;
			while(!await call<[number], boolean>("start_write_config", chunks)){
				if(retry >= 5)
					throw new Error("Could not write config, maximum retries exceeded");

				this.logger.debug("Config read/write already in progress, retrying", retry);
				retry++;
				await sleep(sleep_ms);
				sleep_ms *= 2;
			}

			for (let i = 0; i < chunks; i++){
				const data = buffer.slice(i * this.packet_size, (i + 1) * this.packet_size);
				await call<[number, string], void>("write_config", i, data);
			}

			const end = systemClock.getTimeMs();
			this.logger.debug("Wrote config in " + (end - start) + "ms");
		}
		finally{
			release();
		}
	}


	private async readCache(): Promise<void>{
		const release = await this.cacheMutex.acquire();
		try{
			this.logger.debug("Reading cache...");
			const start = systemClock.getTimeMs();

			let buffer = "";
			try{
				// If length -1 is returned we are already reading or writing (probably a plugin reload)
				let retry = 0;
				let sleep_ms = 2000;
				let length: number;
				do{
					length = await call<[number], number>("start_read_cache", this.cache_packet_size);
					if(length < 0){
						this.logger.debug("Cache read/write already in progress, retrying", retry);
						retry++;
						await sleep(sleep_ms);
						sleep_ms *= 2;
					}
				}
				while(length < 0 && retry < 5);
				if(length < 0)
					throw new Error("Could not read cache, maximum retries exceeded");

				for (let i = 0; i < length; i++){
					buffer += await call<[number], string>("read_cache", i);
				}
				this.logger.debug("Cache buffer", buffer);
			}
			catch(e){
				this.logger.error("Error while reading cache", e);
				throw e;
			}

			let savedData: CacheData = JSON.parse(buffer || "{}");

			// Migrate versions if needed
			if(savedData.version != version){
				// If we have no version we assume 4.0.0
				if(!savedData.version)
					savedData.version = "4.0.0";

				// If we are lower than 4.1.0 we upgrade achievements cache to use sets
				if(savedData.modules?.achievements?.data &&
					savedData.version.localeCompare("4.1.0", undefined, { numeric: true }) < 0){

					this.logger.debug("Migrating achievements cache to include achievement sets");

					for(let appId in savedData.modules.achievements.data){
						let oldData: EntryData & {
							achievements: SteamAppAchievement[];
						} | null = savedData.modules.achievements.data[appId] as any;
						if(!oldData)
							continue;

						savedData.modules.achievements.data[appId] = {
							id: oldData.id,
							title: oldData.title,
							groups: [{
								name: '',
								achievements: oldData.achievements
							}]
						};
					}
				}

				// If we are lower than 4.2.0 we move xenia resolver cache to xenia_marketplace,
				// and convert dates from seconds to strings
				if(savedData.version.localeCompare("4.2.0", undefined, { numeric: true }) < 0){
					if(Object.keys(savedData.resolvers?.xenia?.title_ids ?? {}).length){
						this.logger.debug("Migrating Xenia resolver cache");

						savedData.resolvers.xenia_marketplace ??= {} as any;
						savedData.resolvers.xenia_marketplace.title_ids = savedData.resolvers.xenia.title_ids;
						savedData.resolvers.xenia.title_ids = {};
					}

					if(Object.values(savedData.modules?.metadata?.data ?? {}).some(d => d?.release_date || d?.install_date)){
						this.logger.debug("Migrating Metadata dates cache");

						for(let entry of Object.values(savedData.modules?.metadata?.data ?? {})){
							if(entry?.release_date)
								entry.release_date = new Date((entry.release_date as unknown as number) * 1000).toISOString();
							if(entry?.install_date)
								entry.install_date = new Date((entry.install_date as unknown as number) * 1000).toISOString();
						}
					}
				}
			}
			savedData.version = version;

			this.cacheData = merge({}, Settings.defaultCache, savedData);
			pruneRemovedIntegrations(this.cacheData, Settings.defaultCache);
			const end = systemClock.getTimeMs();
			this.logger.debug("Read cache in " + (end - start) + "ms", this.cacheData);

			this.cacheRead = true;
		}
		finally{
			release();
		}
	}

	public async writeCache(): Promise<void>{
		const release = await this.cacheMutex.acquire();
		try{
			if(!this.cacheRead || this.cacheAllowSaving)
				return;

			this.logger.debug("Writing cache...");
			const start = systemClock.getTimeMs();

			const buffer = JSON.stringify(this.cacheData);
			const chunks = Math.ceil(buffer.length / this.cache_packet_size);

			// If false is returned we are already reading or writing (probably a plugin reload)
			let retry = 0;
			let sleep_ms = 2000;
			while(!await call<[number], boolean>("start_write_cache", chunks)){
				if(retry >= 5)
					throw new Error("Could not write cache, maximum retries exceeded");

				this.logger.debug("Cache read/write already in progress, retrying", retry);
				retry++;
				await sleep(sleep_ms);
				sleep_ms *= 2;
			}

			for (let i = 0; i < chunks; i++){
				const data = buffer.slice(i * this.cache_packet_size, (i + 1) * this.cache_packet_size);
				await call<[number, string], void>("write_cache", i, data);
			}

			const end = systemClock.getTimeMs();
			this.logger.debug("Wrote cache in " + (end - start) + "ms", this.cacheData);
		}
		finally{
			release();
		}
	}


	public async runInDisabledSaveState<TReturn>(action: () => Promise<TReturn>): Promise<TReturn>{
		let releaseConfig = await this.configMutex.acquire();
		try{
			this.configAllowSaving++;
		}
		finally{
			releaseConfig();
		}

		try{
			let releaseCache = await this.cacheMutex.acquire();
			try{
				this.cacheAllowSaving++;
			}
			finally{
				releaseCache();
			}
			
			try{
				return await action();
			}
			finally{
				releaseCache = await this.cacheMutex.acquire();
				try{
					this.cacheAllowSaving--;
					if(this.cacheAllowSaving < 0){
						this.logger.warn("cacheAllowSaving was not 0 when restoring");
						this.cacheAllowSaving = 0;
					}
				}
				finally{
					releaseCache();
				}
			}
		}
		finally{
			releaseConfig = await this.configMutex.acquire();
			try{
				this.configAllowSaving--;
				if(this.configAllowSaving < 0){
					this.logger.warn("configAllowSaving was not 0 when restoring");
					this.configAllowSaving = 0;
				}
			}
			finally{
				releaseConfig();
			}
		}
	}
}