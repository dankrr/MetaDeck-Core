import { FC, useState } from "react";
import { DialogBody, DialogControlsSection, DialogControlsSectionHeader, Field, DialogButton } from "@decky/ui";
import { useMetaDeckState } from "../MetaDeckState";
import { t } from "../useTranslations";

const pageSize = 25;
export const ScanReportComponent: FC = () => {
	const { settings, modules } = useMetaDeckState();
	const [page, setPage] = useState(0);
	const report = settings.cacheData.lastScan;
	if (!report) return <DialogBody><DialogControlsSection><Field label={t("scanNone")} /></DialogControlsSection></DialogBody>;
	const failures = report.modules.flatMap(m => m.failures.map(f => ({...f, module: m.module})));
	const lastPage = Math.max(0, Math.ceil(failures.length / pageSize) - 1);
	const currentPage = Math.min(page, lastPage);
	return <DialogBody>
		<DialogControlsSection>
			<DialogControlsSectionHeader>{t("scanLast")}</DialogControlsSectionHeader>
			<Field label={new Date(report.finishedAt ?? report.startedAt).toLocaleString()} description={report.interrupted ?? t("scanCompleted")} />
			{report.modules.map(m => <Field key={m.module} label={modules[m.module as keyof typeof modules]?.title ?? m.module}
				description={`${m.passed} ${t("scanPassed")} · ${m.failures.length} ${t("scanFailed")} · ${m.noMatch} ${t("scanNoMatch")} · ${m.total} ${t("scanTotal")}`} />)}
			<Field label={t("scanFailureDetails")} description={t("scanLogs")} />
			{failures.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(f =>
				<Field key={f.module + ":" + f.appId} label={f.game} description={`${modules[f.module as keyof typeof modules]?.title ?? f.module} · ${f.appId} · ${f.reason}`} />)}
			{currentPage > 0 && <DialogButton onClick={() => setPage(currentPage - 1)}>{t("scanPrevious")}</DialogButton>}
			{currentPage < lastPage && <DialogButton onClick={() => setPage(currentPage + 1)}>{t("scanNext")}</DialogButton>}
		</DialogControlsSection>
	</DialogBody>;
};
