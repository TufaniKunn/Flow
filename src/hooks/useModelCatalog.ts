import { useEffect, useMemo, useState } from "react";
import { commands, type ModelInfo } from "@/bindings";
import { useModelStore } from "@/stores/modelStore";
import {
  CURATED_ASR,
  type CatalogModel,
  type ModelGroups,
  type ModelRow,
  type PickRole,
} from "@/lib/models/catalog";
import {
  initialCatalogAdvice,
  type AdviceRow,
  type CatalogAdvice,
} from "@/lib/models/catalogData";
import { makeGrading } from "@/lib/models/grading";
import { repoIdOf } from "@/lib/models/retired";
import { useMachineTier } from "./useMachineTier";

const ROLE_VALUES: PickRole[] = ["pick", "faster", "accurate"];
const asRole = (role: string | null): PickRole | null =>
  ROLE_VALUES.find((value) => value === role) ?? null;

/**
 * The app's models joined to the catalog by repo, with the picks, groups and
 * grades for these languages on this machine. Shared by onboarding and the
 * Models page; only curated models the app can download are offered.
 */
export const useModelCatalog = (languages: string[]) => {
  const tier = useMachineTier();
  const infos = useModelStore((s) => s.models);

  const infoByRepo = useMemo(() => {
    const map = new Map<string, ModelInfo>();
    for (const info of infos) {
      const repo = repoIdOf(info);
      if (repo && !info.is_custom && !map.has(repo)) map.set(repo, info);
    }
    return map;
  }, [infos]);

  const infoFor = (model: CatalogModel) => infoByRepo.get(model.repository);

  const offered = useMemo(
    () => CURATED_ASR.filter((m) => infoByRepo.has(m.repository)),
    [infoByRepo],
  );

  // Keyed by the codes: callers may pass a new array every render.
  const langsKey = languages.join();
  const langs = useMemo(
    () => (langsKey ? langsKey.split(",") : []),
    [langsKey],
  );

  // The first answer was injected before React started. Ask Rust again only
  // when languages or tier change.
  const [advice, setAdvice] = useState<CatalogAdvice | undefined>(() =>
    initialCatalogAdvice(),
  );

  useEffect(() => {
    let cancelled = false;
    commands
      .getCatalogAdvice(langs, tier)
      .then((result) => {
        if (cancelled || result.status !== "ok") return;
        try {
          const next = JSON.parse(result.data) as CatalogAdvice;
          if (next.langs.join() === langsKey && next.tier === tier) {
            setAdvice(next);
          }
        } catch {
          // Keep the last good advice.
        }
      })
      .catch(() => {
        // Keep the last good advice.
      });
    return () => {
      cancelled = true;
    };
  }, [langs, langsKey, tier]);

  const activeAdvice =
    advice && advice.langs.join() === langsKey && advice.tier === tier
      ? advice
      : undefined;

  const offeredById = useMemo(
    () => new Map(offered.map((model) => [model.id, model])),
    [offered],
  );

  const picks = useMemo(() => {
    if (!activeAdvice) return [];
    const pickRoles = new Map(
      activeAdvice.picks.map((pick) => [pick.modelId, pick.role]),
    );
    return offered
      .map((model) => {
        const role = asRole(pickRoles.get(model.id) ?? null);
        return role ? { model, role } : null;
      })
      .filter(
        (pick): pick is { model: CatalogModel; role: PickRole } => pick !== null,
      )
      .sort(
        (a, b) =>
          ROLE_VALUES.indexOf(a.role) - ROLE_VALUES.indexOf(b.role),
      );
  }, [activeAdvice, offered]);

  const groups = useMemo((): ModelGroups => {
    if (!activeAdvice) return { picks: [], others: [], partial: [] };
    const pickRoles = new Map(
      activeAdvice.picks.map((pick) => [pick.modelId, pick.role]),
    );
    const rows = (source: AdviceRow[]): ModelRow[] =>
      source.flatMap((row) => {
        const model = offeredById.get(row.modelId);
        if (!model) return [];
        const role =
          asRole(pickRoles.get(row.modelId) ?? null) ?? asRole(row.role);
        return [
          {
            model,
            role,
            missing: row.missing,
            error: row.error,
            wait: row.wait ?? undefined,
          },
        ];
      });
    return {
      picks: rows(activeAdvice.groups.picks),
      others: rows(activeAdvice.groups.others),
      partial: rows(activeAdvice.groups.partial),
    };
  }, [activeAdvice, offeredById]);

  const grading = useMemo(
    () => makeGrading(langs, tier, picks, activeAdvice),
    [langs, tier, picks, activeAdvice],
  );

  /** A catalog model for a ModelInfo id (the backend's), if it's offered. */
  const catalogFor = (infoId: string): CatalogModel | undefined =>
    offered.find((m) => infoByRepo.get(m.repository)?.id === infoId);

  return { tier, offered, picks, groups, grading, infoFor, catalogFor };
};
