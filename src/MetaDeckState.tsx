import { call } from "@decky/api";
import { scanFailureReason, metadataFingerprint, metadataScanState, selectMetadataApps, checkpointReport, checkpointRemaining, networkFailure, type CheckpointEntry, type ScanMode, type ScanReport, type ModuleScanReport } from "./scanReport";
import {createContext, FC, PropsWithChildren, useContext, useEffect, useState} from "react";
import {Settings} from "./settings";
import {t} from "./useTranslations";
import {MetadataModule} from "./modules/metadata/MetadataModule";
import {AsyncMountable, Mounts, systemClock} from "./System";
import {Module, type ModuleIdentifier} from "./modules/Module";
import {getAllNonSteamAppOverviews, toasterToast} from "./util";
import {EventBus} from "./events";
import {SteamAppOverview} from "./SteamTypes";
import { AchievementsModule } from "./modules/achievements/AchievementsModule";
import type { Resolver, ResolverIdentifier } from "./resolvers/Resolver";
import { MultiIdCemuResolver } from "./resolvers/MultiId/MultiIdCemuResolver";
import { MultiIdDolphinResolver } from "./resolvers/MultiId/MultiIdDolphinResolver";
import { MultiIdPCSX2Resolver } from "./resolvers/MultiId/SerialStation/MultiIdPCSX2Resolver";
import { MultiIdRPCS3Resolver } from "./resolvers/MultiId/SerialStation/MultiIdRPCS3Resolver";
import { RetroAchievementsResolver } from "./resolvers/RetroAchievementsResolver";
import { RyujinxSerialResolver } from "./resolvers/RyujinxSerialResolver";
import { RyujinxTitleIdResolver } from "./resolvers/RyujinxTitleIdResolver";
import { XeniaResolver } from "./resolvers/XeniaResolver";
import { XeniaMarketplaceResolver } from "./resolvers/XeniaMarketplaceResolver";
import { MultiIdShadPS4Resolver } from "./resolvers/MultiId/SerialStation/MultiIdShadPS4Resolver";
import { FlatpakResolver } from "./resolvers/FlatpakResolver";
import { findModuleExport } from "@decky/ui";

interface GlobalLoadingData
{
	activeScan?: ScanReport;
	get currentModule(): ModuleLoadingData | undefined

	get module(): keyof Modules | ""

	set module(value: keyof Modules | "")

	get percentage(): number

	get total(): number

	set total(value: number)

	get processed(): number

	set processed(value: number)

	get loading(): boolean

	set loading(value: boolean)

	get modules(): Record<keyof Modules | "", ModuleLoadingData>
}

interface ModuleLoadingData
{
	get module(): Modules[keyof Modules]

	get game(): string

	set game(value: string)

	get description(): string

	set description(value: string)

	get percentage(): number

	get total(): number

	set total(value: number)

	get processed(): number

	set processed(value: number)

	get error(): Error | undefined

	set error(value: Error | undefined)
}

export interface Modules extends Record<ModuleIdentifier, Module<any, any>>{
	readonly metadata: MetadataModule;
	readonly achievements: AchievementsModule;
}

export interface Resolvers extends Record<Exclude<ResolverIdentifier, "shadps4_npwr">, Resolver<any>>{
	readonly ra: RetroAchievementsResolver;

	readonly pcsx2: MultiIdPCSX2Resolver;
	readonly rpcs3: MultiIdRPCS3Resolver;
	readonly shadps4: MultiIdShadPS4Resolver;

	readonly xenia: XeniaResolver;

	readonly dolphin: MultiIdDolphinResolver;
	readonly cemu: MultiIdCemuResolver;
	readonly ryujinx_titleid: RyujinxTitleIdResolver;  // Settings/cache use ryujinx_serial
	readonly ryujinx_serial: RyujinxSerialResolver;



	readonly flatpak: FlatpakResolver;
}

export interface MetaDeckStateContext
{
	readonly loadingData: GlobalLoadingData,
	readonly modules: Modules,
	readonly resolvers: Resolvers,
	readonly overviews: SteamAppOverview[],
	readonly rootOverviews: SteamAppOverview[],
	readonly settings: Settings,
	readonly mounts: Mounts,
	readonly eventBus: EventBus,

	excludedApps: number[],
	setExcludedApps(apps: number[]): void,
	onExcludedChange(oldExcluded: number[], newExcluded: number[]): Promise<void>,

	clear(): Promise<void>,
	refresh(mode?: ScanMode): Promise<void>,
}

class GlobalLoadingDataImpl implements GlobalLoadingData
{
	activeScan?: ScanReport;
	private readonly state: MetaDeckState;

	constructor(outer: MetaDeckState)
	{
		this.state = outer;

	}

	get currentModule(): ModuleLoadingData
	{
		return this.modules[this.module]
	}

	private _module: keyof Modules | "" = ""
	
	get module(): keyof Modules | ""
	{
		return this._module;
	}

	set module(value: keyof Modules | "")
	{
		this._module = value;
		this.state.notifyUpdate();
	}

	get percentage(): number
	{
		return this.total ? (this.processed / this.total) * 100 : 0;
	}

	private _total: number = 0;

	get total(): number
	{
		return this._total;
	}

	set total(value: number)
	{
		this._total = value;
		this.state.notifyUpdate();
	}

	private _processed: number = 0;

	get processed(): number
	{
		return this._processed;
	}

	set processed(value: number)
	{
		this._processed = value;
		this.state.notifyUpdate();
	}

	private _loading = false;

	get loading(): boolean
	{
		return this._loading;
	}

	set loading(value: boolean)
	{
		this._loading = value;
		this.state.notifyUpdate();
	}

	private readonly _modules: Record<keyof Modules | "", ModuleLoadingData> = {} as any;

	get modules(): Record<keyof Modules | "", ModuleLoadingData>
	{
		return this._modules;
	}

}

class ModuleLoadingDataImpl implements ModuleLoadingData
{
	private readonly state: MetaDeckState;

	constructor(outer: MetaDeckState, identifier: keyof Modules)
	{
		this.state = outer;
		this._module = this.state.modules[identifier];
	}

	private readonly _module: Modules[keyof Modules]

	get module(): Modules[keyof Modules]
	{
		return this._module;
	}

	private _game = t("loading");
	
	get game(): string
	{
		return this._game;
	}

	set game(value: string)
	{
		this._game = value;
		this.state.notifyUpdate();
	}

	private _description = "";
	
	get description(): string
	{
		return this._description;
	}

	set description(value: string)
	{
		this._description = value;
		this.state.notifyUpdate();
	}

	get percentage(): number
	{
		return this.total ? (this.processed / this.total) * 100 : 0;
	}

	private _total = 0;
	
	get total(): number
	{
		return this._total;
	}

	set total(value: number)
	{
		this._total = value;
		this.state.notifyUpdate();
	}

	private _processed = 0;
	
	get processed(): number
	{
		return this._processed;
	}

	set processed(value: number)
	{
		this._processed = value;
		this.state.notifyUpdate();
	}

	private _error: Error | undefined;
	
	get error(): Error | undefined
	{
		return this._error;
	}

	set error(value: Error | undefined)
	{
		this._error = value;
		this.state.notifyUpdate();
	}
}

export type CacheEvent = {
	type: "added" | "removed" | "updated" | "observerResultsUpdated";
	query: {
		queryKey: any[];
		state: {
			data?: any;
			dataUpdateCount: number;
			dataUpdatedAt: number; // Date.getTime()

			error: Error | null;
			errorUpdateCount: number;
			errorUpdatedAt: number; // Date.getTime()

			fetchFailureCount: 0;
			fetchFailureReason: Error | null;
			fetchMeta: null;
			fetchStatus: "idle";

			isInvalidated: boolean;
			status: "success" | "error";
		};
	};
	action: {
		data?: any;
		dataUpdatedAt: number; // Date.getTime()
		type: "success" | "error";
	}
};

export class MetaDeckState implements AsyncMountable{
	private readonly _loadingData: GlobalLoadingData = new GlobalLoadingDataImpl(this)

	private readonly _settings: Settings;
	private readonly _mounts: Mounts;
	private readonly _modules: Modules;
	private readonly _resolvers: Resolvers;
	private readonly _eventBus: EventBus

	constructor(eventBus: EventBus, mounts: Mounts){
		const self = this;
		this._settings = new Settings(this);
		this._eventBus = eventBus;
		this._mounts = mounts;
		const module = this;
		
		module.queryCache = findModuleExport(mProp => (
			typeof mProp === 'object' &&
			typeof mProp.getQueryCache === 'function'
		));
		console.log("Cache", module.queryCache);

		this.mounts.addMount({
			mount(){
				window.MetaDeck = self.state;
				return module.settings.readSettings();
			},
			dismount(){
				delete window.MetaDeck;
				return Promise.resolve();
			}
		});
		this._modules = {
			metadata: new MetadataModule(this),
			achievements: new AchievementsModule(this)
		};
		this._resolvers = {
			ra: new RetroAchievementsResolver(this),

			pcsx2: new MultiIdPCSX2Resolver(this),
			rpcs3: new MultiIdRPCS3Resolver(this),
			shadps4: new MultiIdShadPS4Resolver(this),

			xenia: new XeniaResolver(this),
			xenia_marketplace: new XeniaMarketplaceResolver(this),

			dolphin: new MultiIdDolphinResolver(this),
			cemu: new MultiIdCemuResolver(this),
			ryujinx_titleid: new RyujinxTitleIdResolver(this),
			ryujinx_serial: new RyujinxSerialResolver(this),



			flatpak: new FlatpakResolver(this)
		};
		this.mounts.addMount(this);
		for (let key of Object.keys(this.modules)){
			this.loadingData.modules[key as keyof Modules] = new ModuleLoadingDataImpl(this, this.modules[key as keyof Modules].identifier);
		}
	}


	public queryCache!: {
		getQueryCache(): {
			findAll(options: { predicate: (query: CacheEvent['query']) => boolean; }): CacheEvent['query'][];
			subscribe(callback: (event: CacheEvent) => void): () => void; // Returns function to call to unsubscribe
			notify(event: CacheEvent): void;
		};
		invalidateQueries(params: {
			queryKey: any[];
			exact?: boolean;
		}): any;
	}

	get state(): MetaDeckStateContext
	{
		return {
			loadingData: this.loadingData,
			modules: this.modules,
			resolvers: this.resolvers,
			overviews: this.overviews,
			rootOverviews: this.rootOverviews,
			settings: this.settings,
			mounts: this.mounts,
			eventBus: this.eventBus,

			excludedApps: this.excludedApps,
			setExcludedApps: (apps: number[]) => this.excludedApps = apps,
			onExcludedChange: (oldExcluded: number[], newExcluded: number[]) => this.onExcludedChange(oldExcluded, newExcluded),
			
			clear: () => this.clear(),
			refresh: (mode) => this.refresh(mode)
		};
	}

	get modules(): Modules
	{
		return this._modules;
	}

	get resolvers(): Resolvers
	{
		return this._resolvers;
	}

	get loadingData(): GlobalLoadingData
	{
		return this._loadingData;
	}

	get excludedApps(): number[]
	{
		return this.settings.config.excluded_apps;
	}

	set excludedApps(apps: number[])
	{
		this.settings.config.excluded_apps = apps;
		void this.settings.writeConfig();
	}

	get overviews(): SteamAppOverview[]
	{
		return this.rootOverviews
			.filter(a => !this.excludedApps.includes(a.appid));
	}

	get rootOverviews(): SteamAppOverview[]
	{
		return getAllNonSteamAppOverviews()
			.sort((a, b) => (a.sort_as.localeCompare(b.sort_as)));
	}

	get apps(): number[]
	{
		return this.overviews.map(overview => overview.appid);
	}

	get settings(): Settings
	{
		return this._settings;
	}

	get mounts(): Mounts
	{
		return this._mounts;
	}

	get eventBus(): EventBus
	{
		return this._eventBus;
	}

	mount(): Promise<void>{
		return this.settings.writeSettings();
	}

	dismount(): Promise<void>{
		return this.settings.writeSettings();
	}

	async refresh(mode?: ScanMode): Promise<void>
	{
		if (this.loadingData.loading) return;
		if (mode && mode !== "achievements") return this.refreshCheckpoint(mode);
		const report: ScanReport = {mode, startedAt: new Date().toISOString(), modules: []};
		this.loadingData.activeScan = report;
		const modules = (Object.values(this.modules) as Module<any, any, any>[]).filter(mod => mod.isValid && (!mode || mod.identifier === (mode === "achievements" ? "achievements" : "metadata")));
		const metadataState = metadataScanState(this.settings.cacheData.metadataScan, this.settings.cacheData.lastScan);
		this.settings.cacheData.metadataScan = metadataState;
		const fingerprint = (id: number) => metadataFingerprint(appStore.GetAppOverviewByAppID(id)?.display_name ?? "");
		toasterToast(t("refreshingData"));
		this.loadingData.loading = true;
		this.loadingData.total = modules.length;
		this.loadingData.processed = 0;
		try {
			await this.settings.runInDisabledSaveState(async () => {
				for (const module of modules) {
					const selected = module.apps;
					const result: ModuleScanReport = {module: module.identifier, total: new Set(selected).size, passed: 0, noMatch: 0, failures: []};
					report.modules.push(result);
					this.loadingData.module = module.identifier;
					const progress = this.loadingData.currentModule;
					if (progress) {
						progress.error = undefined;
						progress.total = result.total;
						progress.processed = 0;
					}
					await module.refresh(result, selected, false, module.identifier === "metadata" ? (id, failure, matched) => {
						if (failure) metadataState.pending[id] = failure;
						else {
							delete metadataState.pending[id];
							metadataState.fingerprints[id] = fingerprint(id);
							if (matched) delete metadataState.unmatchedCheckedAt[id];
							else metadataState.unmatchedCheckedAt[id] = Date.now();
						}
					} : undefined);
					if (progress) {
						progress.error = undefined;
						progress.game = t("initializing");
						progress.description = "";
						progress.total = 0;
						progress.processed = 0;
					}
					this.loadingData.processed++;
				}
			});
		} catch (error) {
			report.interrupted = scanFailureReason(error);
		} finally {
			report.finishedAt = new Date().toISOString();
			this.settings.cacheData.lastScan = report;
			this.loadingData.activeScan = undefined;
			try {
				await this.settings.writeSettings();
			} catch (error) {
				report.interrupted = "Could not save scan results: " + scanFailureReason(error);
			} finally {
				if (this.loadingData.currentModule) this.loadingData.currentModule.error = undefined;
				this.loadingData.loading = false;
				this.loadingData.total = 0;
				this.loadingData.processed = 0;
				this.notifyUpdate();
			}
		}
	}

    // Metadata-only scans use a durable, bounded-by-library journal. Achievement refresh
    // retains its original entry point and never writes this checkpoint.
    async refreshCheckpoint(mode: Exclude<ScanMode, "achievements">): Promise<void> {
        const cache = this.settings.cacheData;
        const module = this.modules.metadata;
        if (!module?.isValid || this.loadingData.loading) return;
        let checkpoint = cache.metadataCheckpoint;
        if (checkpoint && mode !== "resume") return;
        if (!checkpoint && mode === "resume") return;
        const metadataState = metadataScanState(cache.metadataScan, cache.lastScan);
        cache.metadataScan = metadataState;
        const fingerprint = (id: number) => metadataFingerprint(appStore.GetAppOverviewByAppID(id)?.display_name ?? "");
        const eligible = module.apps;
        let paused = false, networkStreak = 0, lastFlush = Date.now();
        let batch: CheckpointEntry[] = [];
        let outstanding = Promise.resolve();
        let transient: CheckpointEntry[] = [];
        const flush = async () => {
            if (!batch.length) return outstanding;
            const rows = batch; batch = []; lastFlush = Date.now();
            outstanding = outstanding.then(async () => {
                await call<[string, CheckpointEntry[]], void>("checkpoint_results", checkpoint!.startedAt, rows);
                checkpoint!.completed.push(...rows.map(row => ({appId:row.appId,matched:row.matched,failure:row.failure})));
            });
            return outstanding;
        };
        const commit = (row: CheckpointEntry) => {
            if (row.failure) metadataState.pending[row.appId] = row.failure;
            else {
                delete metadataState.pending[row.appId];
                metadataState.fingerprints[row.appId] = row.fingerprint;
                if (row.matched) delete metadataState.unmatchedCheckedAt[row.appId];
                else metadataState.unmatchedCheckedAt[row.appId] = row.checkedAt;
            }
            batch.push(row);
        };
        this.loadingData.loading = true;
        this.loadingData.module = "metadata";
        this.loadingData.total = 1;
        this.loadingData.processed = 0;
        let report: ScanReport | undefined;
        try {
            await this.settings.runInDisabledSaveState(async () => {
                if (!checkpoint) {
                    const selected = selectMetadataApps(mode as "full"|"quick"|"retry", eligible, metadataState, fingerprint,
                        id=>module.hasCachedData(id), id=>module.hasData(id), Date.now());
                    const startedAt = new Date(Math.max(Date.now(), (Date.parse(cache.lastScan?.startedAt ?? "") || 0) + 1)).toISOString();
                    checkpoint = {startedAt,mode:mode as "full"|"quick"|"retry",selected,completed:[]};
                    await call<[string,string],void>("begin_metadata_checkpoint", checkpoint.startedAt, checkpoint.mode);
                    for (let i=0; i<selected.length; i+=400)
                        await call<[string,number[],boolean],void>("checkpoint_plan",checkpoint.startedAt,selected.slice(i,i+400),false);
                    await call<[string,number[],boolean],void>("checkpoint_plan",checkpoint.startedAt,[],true);
                    cache.metadataCheckpoint = checkpoint;
                }
                const remaining = checkpointRemaining(checkpoint,eligible);
                const result = checkpointReport(checkpoint,eligible);
                report = {mode:checkpoint.mode,startedAt:checkpoint.startedAt,modules:[result]};
                this.loadingData.activeScan = report;
                const progress = this.loadingData.currentModule;
                if (progress) {progress.total = result.total;progress.processed = result.total-remaining.length;progress.error=undefined;}
                await module.refresh(result, remaining, true, async (id,failure,matched) => {
                    const row: CheckpointEntry = {appId:id,matched,failure,fingerprint:fingerprint(id),checkedAt:Date.now(),
                        hasCache:module.hasCachedData(id),data:module.data[id] ?? module.notCachedData[id] ?? null,provider:module.dataProviders[id]};
                    // Consecutive connectivity failures do not become completed work.
                    // Ordinary per-game or provider errors still use the retry queue.
                    if ((typeof navigator !== "undefined" && navigator.onLine === false) && !matched) {
                        paused = true;
                        transient.push(row);
                    } else if (networkFailure(failure)) {
                        transient.push(row);
                        if (++networkStreak >= 4) paused = true;
                    } else {
                        if (!paused) { for (const entry of transient) commit(entry); transient=[]; }
                        networkStreak=0;
                        commit(row);
                    }
                    if (batch.length >= 8 || Date.now()-lastFlush >= 15000) await flush();
                }, () => {
                    if (typeof navigator !== "undefined" && navigator.onLine === false) paused=true;
                    return paused;
                });
                if (!paused) for(const entry of transient) commit(entry);
                await flush();
            });
            if (!checkpoint || !report) throw new Error("Scan setup did not complete");
            const remaining = checkpointRemaining(checkpoint,eligible);
            if (paused || remaining.length) {
                report.modules=[checkpointReport(checkpoint,eligible)];
                report.interrupted="Connection interrupted. Resume when online.";
                toasterToast(t("scanPaused") + " · " + checkpoint.completed.length + "/" + checkpoint.selected.length);
                return; // journal is durable; no whole-cache rewrite on pause.
            }
            report.modules=[checkpointReport(checkpoint,eligible)];
            report.finishedAt=new Date().toISOString();
            cache.lastScan=report;
            delete cache.metadataCheckpoint;
            try {
                await this.settings.writeSettings();
                await call<[string],void>("finish_metadata_checkpoint",checkpoint.startedAt);
                const result = report.modules[0];
                toasterToast(t("scanCompleted") + ": " + result.passed + " " + t("scanPassed") + " · " + result.failures.length + " " + t("scanFailed") + " · " + result.noMatch + " " + t("scanNoMatch"));
            } catch(error) {
                cache.metadataCheckpoint=checkpoint;
                report.interrupted="Could not finalize cache: "+scanFailureReason(error);
                throw error;
            }
        } catch(error) {
            if (report) report.interrupted=scanFailureReason(error);
            // The last durable batch remains valid. A resume replays only committed results.
            console.warn("MetaDeck: metadata checkpoint interrupted",scanFailureReason(error));
            toasterToast(t("scanInterrupted"));
        } finally {
            this.loadingData.activeScan=undefined;
            this.loadingData.loading=false;
            this.loadingData.total=0;
            this.loadingData.processed=0;
            if(this.loadingData.currentModule)this.loadingData.currentModule.error=undefined;
            this.notifyUpdate();
        }
    }

	async clear(): Promise<void>
	{
		this.loadingData.loading = true;
		this.loadingData.total = 0;
		this.loadingData.processed = 0;
		this.notifyUpdate();
		await this.settings.runInDisabledSaveState(async () => {
			for (let module of (Object.values(this.modules) as Module<any, any>[])){
				await module.clearCache();
			}
			for (let resolver of (Object.values(this.resolvers) as Resolver<any>[])){
				await resolver.clearCache();
			}
		});
		await this.state.settings.writeSettings();

		toasterToast(t("cacheCleared"));
		
		this.loadingData.loading = false;
		this.notifyUpdate();
	}

	async onExcludedChange(oldExcluded: number[], newExcluded: number[]){
		await this.settings.runInDisabledSaveState(async () => {
			for(let module of Object.values(this.state.modules)){
				await module.onExcludedChange(oldExcluded, newExcluded);
			}
		});

		await this.settings.writeSettings();
	}

	notifyUpdate(): void
	{
		void this.eventBus.emit("Update", { createdAt: systemClock.getTimeMs() });
	}
}

export const MetaDeckStateContext = createContext<MetaDeckStateContext>(null as any);

export const useMetaDeckState = () => useContext(MetaDeckStateContext);

interface Props extends PropsWithChildren
{
	metaDeckState: MetaDeckState;
}

export const MetaDeckStateContextProvider: FC<Props> = ({children, metaDeckState}) => {
	const [publicMetaDeckState, setPublicMetaDeckState] = useState<MetaDeckStateContext>({...metaDeckState.state});

	useEffect(() => {
		function onUpdate()
		{
			setPublicMetaDeckState({...metaDeckState.state});
		}

		const unsubscribe = metaDeckState.eventBus.on("Update", onUpdate);

		return () => unsubscribe();
	}, []);


	return (
		   <MetaDeckStateContext.Provider
				value={{...publicMetaDeckState}}
		   >
			   {children}
		   </MetaDeckStateContext.Provider>
	);
};