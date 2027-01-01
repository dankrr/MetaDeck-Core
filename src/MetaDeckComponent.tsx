import { metadataScanState, scanFailureReason, type ScanMode } from "./scanReport";
import {useMetaDeckState, type Modules} from "./MetaDeckState";
import {FC, useEffect, useState, type CSSProperties, type ReactElement} from "react";
import {useTranslations} from "./useTranslations";
import {ButtonItem, PanelSection, PanelSectionRow, Navigation, Field, ProgressBar, GamepadEvent, GamepadButton} from "@decky/ui";
import {FaArrowLeft, FaCog, FaSync, FaTrash} from "react-icons/fa";
import React from "react";
import { truncate } from "lodash-es";

const SettingsButton: FC = () =>
{
	const t = useTranslations();

	return (
		<ButtonItem
			layout="below"
			onClick={() =>
			{
				Navigation.CloseSideMenus();
				Navigation.Navigate("/metadeck-core/settings");
			}}
		>
			<div style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
				<FaCog />
				<span style={{ marginLeft: "auto", textAlign: "right", width: "100%" }}>{t("settings")}</span>
			</div>
		</ButtonItem>
	);
};

const RefreshButton: FC<{mode: ScanMode, label: string, disabled?: boolean}> = ({mode, label, disabled}) =>
{
	const { refresh } = useMetaDeckState();

	return (
		<ButtonItem
			layout="below"
			disabled={disabled}
			onClick={() => 
			{
				void refresh(mode);
			}}
		>
			<div style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
				<FaSync />
				<span style={{ marginLeft: "auto", textAlign: "right", width: "100%" }}>{label}</span>
			</div>
		</ButtonItem>
	);
};

const CacheButton: FC = () =>
{
	const t = useTranslations();
	const { clear } = useMetaDeckState();

	return (
		<ButtonItem 
			layout="below"
			onClick={() => 
			{
				void clear();
			}}
		>
			<div style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
				<FaTrash />
				<span style={{ marginLeft: "auto", textAlign: "right", width: "100%" }}>{t("clear")}</span>
			</div>
		</ButtonItem>
	);
};

const LoadingProgressBar: FC = () =>
{
	const t = useTranslations();
	const { loadingData } = useMetaDeckState();
	const [css, setCss] = useState<CSSProperties>();
	useEffect(() => {
		const def: CSSProperties = {
			whiteSpace: "pre-wrap"
		};
		if (loadingData.currentModule?.error) 
			def.color = "red";
		setCss(def);
	}, [loadingData]);

	return <>
		<Field
			label={t("loading")}
			description={`${(loadingData.currentModule?.module.title ? loadingData.currentModule.module.title + (loadingData.currentModule.total ? ` - ${loadingData.currentModule.processed}/${loadingData.currentModule.total}` : '') : undefined)}`}
			bottomSeparator="none"
		/>
		<ProgressBar
			focusable={false}
			indeterminate={!loadingData.currentModule?.total}
			nProgress={loadingData.currentModule?.percentage}
		/>
		<Field
			label={loadingData.currentModule?.game}
			description={
				<div style={css} className="ProgressBarDescription_debug">
					{(loadingData.currentModule?.error) ? <>{t("error")}<br /></> : undefined}
					{loadingData.currentModule?.error ? <>{scanFailureReason(loadingData.currentModule.error)}</> : loadingData.currentModule?.description}
				</div>}
			bottomSeparator="none"
		/>
	</>;
};

let activeModule: keyof Modules | null = null;
const ModulesList: FC = () => {
	const t = useTranslations();
	const { modules } = useMetaDeckState();
	const [active, setActive] = useState(activeModule);

	const handleBack = (event: GamepadEvent) => {
		if(event.detail.button == GamepadButton.CANCEL){
			setActive(null);
			activeModule = null;
			event.stopImmediatePropagation();
		}
	};
	
	return <>
		{
			active &&
			<PanelSectionRow key='back'>
				<Field
					label={t('back')}
					childrenLayout="below"
					icon={<FaArrowLeft/>}
					onActivate={() => {
						setActive(null);
						activeModule = null;
					}}
					onButtonDown={handleBack}>
				</Field>
			</PanelSectionRow>
		}
		{
			!active ?
				(Object.values(modules) as Modules[keyof Modules][])
					.filter(m => m.isValid)
					.map(m => {
						let apps = m.apps;
						let hasData = apps.filter(a => m.hasData(a));

						return <PanelSectionRow key={m.identifier}>
							<Field
								label={m.title}
								icon={m.icon}
								description={`${hasData.length}/${apps.length}`}
								childrenLayout="below"
								onActivate={() => {
									if(hasData.length){
										setActive(m.identifier);
										activeModule = m.identifier;
									}
								}}
								onButtonDown={handleBack}>
								<ProgressBar
									focusable={false}
									nProgress={(hasData.length / apps.length * 100)}
								/>
							</Field>
						</PanelSectionRow>;
					}) :
				(modules[active].providers
					.map(p => {
						let apps = p.apps;
						let hasDataModule = apps.filter(a => modules[active].hasData(a));
						let hasDataProvider = apps.filter(a => modules[active].dataProviders[a] === p.identifier);

						return <PanelSectionRow key={p.identifier}>
							<Field
								label={p.title}
								icon={p.icon}
								description={`${hasDataProvider.length}/${hasDataModule.length} - ${p.identifier}`}
								disabled={!p.enabled}
								childrenLayout="below"
								focusable={true}
								onButtonDown={handleBack}>
								<ProgressBar
									focusable={false}
									nProgress={(hasDataProvider.length / hasDataModule.length * 100)}
								/>
							</Field>
						</PanelSectionRow>;
					}) as (ReactElement | undefined)[])
					.concat(modules[active].apps
						.filter(a => modules[active].hasData(a))
						.map(a => {
							let data = modules[active].fetchData(a);
							let provider = modules[active].dataProviders[a];

							if(data){
								return <PanelSectionRow key={a}>
									<Field
										label={appStore.GetAppOverviewByAppID(a).display_name}
										description={<div style={{whiteSpace: "pre-wrap"}}>{(
											(provider ? provider + " - " : "") +
											truncate(modules[active].progressDescription(data as any), {
												'length': 100,
												'omission': "..."
											})
										)}</div>}
										onActivate={() => {
											Navigation.CloseSideMenus();
											Navigation.Navigate(`/metadeck-core/provider/${modules[active].identifier}`);
										}}
										onButtonDown={handleBack}>
									</Field>
								</PanelSectionRow>;
							}
							else
								return undefined;
						}))
		}
	</>
};

export const MetaDeckComponent: FC = () => {
	const { loadingData, settings } = useMetaDeckState();
	const checkpoint = settings.cacheData.metadataCheckpoint;
	const t = useTranslations();
	const pending = Object.values(metadataScanState(settings.cacheData.metadataScan, settings.cacheData.lastScan).pending);
	const report = settings.cacheData.lastScan;
	const [page, setPage] = useState(0);
	const pageSize = 5;
	const current = Math.min(page, Math.max(0, Math.ceil(pending.length / pageSize) - 1));
	return (
		<PanelSection>
			{
				(!loadingData.loading) &&
				<>
					<PanelSectionRow>
						<SettingsButton />
					</PanelSectionRow>
					<PanelSectionRow>
						<RefreshButton mode="quick" label={t("scanQuick")} disabled={!!checkpoint} />
					</PanelSectionRow>
					{checkpoint && <PanelSectionRow><RefreshButton mode="resume" label={t("scanResume") + " (" + checkpoint.completed.length + "/" + checkpoint.selected.length + ")"} /></PanelSectionRow>}
					<PanelSectionRow><RefreshButton mode="full" label={t("scanFull")} disabled={!!checkpoint} /></PanelSectionRow>
					<PanelSectionRow><RefreshButton mode="retry" label={t("scanRetry") + " (" + pending.length + ")"} disabled={!pending.length || !!checkpoint} /></PanelSectionRow>
					<PanelSectionRow><RefreshButton mode="achievements" label={t("scanAchievements")} disabled={!!checkpoint} />
					</PanelSectionRow>
                    <PanelSectionRow>
                        <Field label={t("scanLast")} description={report ? [new Date(report.finishedAt ?? report.startedAt).toLocaleString() + (report.mode ? " · " + report.mode : ""), ...(report.interrupted ? [report.interrupted] : []), ...report.modules.map(m => m.module + ": " + m.passed + " " + t("scanPassed") + " · " + m.failures.length + " " + t("scanFailed") + " · " + m.noMatch + " " + t("scanNoMatch"))].join("\n") : t("scanNone")} />
                    </PanelSectionRow>
                    {pending.slice(current * pageSize, (current + 1) * pageSize).map(f => <PanelSectionRow key={f.appId}><Field label={f.game} description={f.reason} /></PanelSectionRow>)}
                    {current > 0 && <PanelSectionRow><ButtonItem onClick={() => setPage(current - 1)}>{t("scanPrevious")}</ButtonItem></PanelSectionRow>}
                    {(current + 1) * pageSize < pending.length && <PanelSectionRow><ButtonItem onClick={() => setPage(current + 1)}>{t("scanNext")}</ButtonItem></PanelSectionRow>}
					<PanelSectionRow>
						{!checkpoint && <CacheButton />}
					</PanelSectionRow>
				</>
			}
			{
				(loadingData.loading || loadingData.currentModule?.error) &&
				<PanelSectionRow>
					<LoadingProgressBar />
				</PanelSectionRow>
			}
			{
				(!loadingData.loading) &&
				<PanelSectionRow>
					<ModulesList />
				</PanelSectionRow>
			}
		</PanelSection>
	);
};