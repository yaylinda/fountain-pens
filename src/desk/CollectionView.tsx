import {
  SidebarCard,
  SidebarSection,
  SidebarFacts,
  SidebarActions,
} from "./Sidebar";
import { PenArchiveAction } from "./PenArchiveAction";
import { RefillNeededAction } from "./RefillNeededAction";
import { FillStatus } from "./FillStatus";
import { InkColors } from "./InkColors";
import type { JournalEntry } from "../lib/collection";
import {
  PenIdentity,
  PenSummary,
  PenDetails,
  InkIdentity,
  InkDetails,
  DateStamp,
} from "./Identity";
import { Icon } from "./Icon";
import { useState } from "react";
import { Input, Label, Text, XStack, YStack } from "tamagui";
import {
  byName,
  byPenName,
  deriveCollection,
  getSwatch,
  inkLabel,
  isCleaning,
  matches,
  needsRefillOrEmpty,
  penDescription,
  penLabel,
  realInkIds,
  type Collection,
} from "../lib/collection";
import type { Ink, Pen } from "../models/types";
import { getInkReference } from "../lib/inkReference";
import { Action, Muted } from "./ui";

const collectionKey = (ink: Ink) => JSON.stringify([ink.brand, ink.collection.trim()]);
const inkName = (ink: Ink) => ink.name.replace(/^\[Day \d+\]\s*/i, "");
const inkSorts = [
  ["collection", "Collection / day"],
  ["name-asc", "Ink name: A–Z"],
  ["name-desc", "Ink name: Z–A"],
] as const;
type InkSort = (typeof inkSorts)[number][0];

export function CollectionView({
  kind,
  collection,
  model,
  onRefill,
  onHistory,
  detailId,
  inkedOnly = false,
  onInkedOnlyChange,
}: {
  detailId?: string;
  inkedOnly?: boolean;
  onInkedOnlyChange?: (enabled: boolean) => void;
  onRefill: (penId: string) => void;
  onHistory: (entry: JournalEntry) => void;
  kind: "pens" | "inks";
  collection: Collection;
  model: ReturnType<typeof deriveCollection>;
}) {
  const [query, setQuery] = useState("");
  const [brand, setBrand] = useState("");
  const [inkCollection, setInkCollection] = useState("");
  const [inkSort, setInkSort] = useState<InkSort>("collection");
  const [showAllBrands, setShowAllBrands] = useState(false);
  const [selected, setSelected] = useState(detailId || "");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [inksInUse, setInksInUse] = useState(false);
  const [needsInk, setNeedsInk] = useState(false);
  const inUse = kind === "pens" ? inkedOnly : inksInUse;
  const setInUse = kind === "pens" ? onInkedOnlyChange : setInksInUse;
  const inUsePenIds = new Set(model.inked.map((pen) => pen.id));
  const available = (item: Pen | Ink) => includeArchived || !item.archived;
  const matchesPenStatus = (pen: Pen) =>
    (!inkedOnly || inUsePenIds.has(pen.id)) &&
    (!needsInk || needsRefillOrEmpty(pen, model.latest.get(pen.id)));
  const currentFill = (penId: string): Ink[] => {
    const fill = model.latest.get(penId);
    return fill
      ? realInkIds(fill).flatMap((id) => {
          const ink = model.inkById.get(id);
          return ink ? [ink] : [];
        })
      : [];
  };
  // Pen counts reflect the selected statuses, not search or brand selection.
  const brandCounts = new Map<string, number>();
  const brandItems = kind === "pens"
    ? collection.pens.filter((pen) => available(pen) && matchesPenStatus(pen))
    : collection.inks.filter(available);
  for (const item of brandItems)
    brandCounts.set(item.brand, (brandCounts.get(item.brand) || 0) + 1);
  if (brand && !brandCounts.has(brand)) brandCounts.set(brand, 0);
  const brands = [...brandCounts.keys()].sort(
    (a, b) => brandCounts.get(b)! - brandCounts.get(a)! || a.localeCompare(b),
  );
  const visibleBrands = showAllBrands
    ? brands
    : brands.filter((name, index) => index < 5 || name === brand);
  const canExpandBrands = showAllBrands
    ? brands.length > 5
    : brands.length > visibleBrands.length;
  const resetFilters = () => {
    setQuery("");
    setBrand("");
    setInkCollection("");
    setInkSort("collection");
    setShowAllBrands(false);
    setIncludeArchived(false);
    setInUse?.(false);
    setNeedsInk(false);
    setSelected("");
  };
  const clearFiltersButton = (
    <button
      type="button"
      className="filter-reset"
      disabled={!(brand || query || includeArchived || inUse || needsInk || inkCollection || inkSort !== "collection")}
      onClick={resetFilters}
    >
      Clear filters
    </button>
  );
  const pens = [...collection.pens]
    .sort(byPenName)
    .filter(
      (p) =>
        available(p) &&
        (!brand || p.brand === brand) &&
        matchesPenStatus(p) &&
        matches(
          query,
          penLabel(p),
          penDescription(p),
          p.details,
          ...currentFill(p.id).map(inkLabel),
        ),
    );
  const editions = new Map<string, Ink>();
  if (kind === "inks") {
    for (const ink of collection.inks) {
      if (ink.collection.trim() && (!brand || ink.brand === brand)) {
        editions.set(collectionKey(ink), ink);
      }
    }
  }
  const editionOptions = [...editions].sort(([, a], [, b]) =>
    byName(a.brand, b.brand) || byName(a.collection, b.collection),
  );
  const inks = kind === "inks" ? collection.inks
    .filter(
      (i) =>
        available(i) &&
        (!brand || i.brand === brand) &&
        (!inkCollection || collectionKey(i) === inkCollection) &&
        (!inUse || model.currentPens(i.id).length > 0) &&
        matches(query, inkLabel(i), i.collection, i.details, ...(i.reference?.properties ?? [])),
    )
    .sort((a, b) => {
      const alphabetic = byName(inkName(a), inkName(b));
      const byEdition = byName(a.brand, b.brand) || byName(a.collection, b.collection);
      return inkSort === "collection"
        ? byEdition || byName(a.name, b.name)
        : (inkSort === "name-desc" ? -alphabetic : alphabetic) || byEdition;
    }) : [];
  const pen = kind === "pens" ? model.penById.get(selected) : undefined;
  const ink = kind === "inks" ? model.inkById.get(selected) : undefined;
  const item = pen || ink;
  const resultCount = kind === "pens" ? pens.length : inks.length;
  const reference = getInkReference(ink);
  const swatch = getSwatch(ink);
  const entry = pen && model.latest.get(pen.id);
  const lastWritten =
    entry &&
    model.writingLogs
      .filter((log) => log.refillId === entry.id)
      .sort((a, b) => b.writtenOn.localeCompare(a.writtenOn))[0];
  return (
    <div className={detailId ? "ink-detail-view" : "collection-view"}>
      {!detailId && (
        <YStack gap={16} minWidth={0}>
          <Label className="visually-hidden" htmlFor="collection-search">
            Search {kind}
          </Label>
          <Input
            id="collection-search"
            type="search"
            value={query}
            onChangeText={(value) => {
              setQuery(value);
              setSelected("");
            }}
            placeholder={
              kind === "pens"
                ? "Brand, model, nib or current ink…"
                : "Brand, ink or collection…"
            }
          />
          <div
            className="current-use-filter"
            role="group"
            aria-label="Filter by status"
          >
            <button
              type="button"
              className="in-use-toggle"
              aria-pressed={inUse}
              onClick={() => {
                setInUse?.(!inUse);
                setSelected("");
              }}
            >
              <Icon name="ink" /> {kind === "pens" ? "Currently inked" : "In use"}
              <span className="toggle-track" aria-hidden="true">
                <span />
              </span>
            </button>
            {kind === "pens" && (
              <button
                type="button"
                className="in-use-toggle"
                aria-pressed={needsInk}
                onClick={() => {
                  setNeedsInk(!needsInk);
                  setSelected("");
                }}
              >
                Needs refill or cleaned & empty
                <span className="toggle-track" aria-hidden="true">
                  <span />
                </span>
              </button>
            )}
          </div>
          <div
            className="brand-filter"
            role="group"
            aria-label="Filter by brand"
          >
            <div className="brand-chips" id={`brands-${kind}`}>
              {visibleBrands.map((name) => (
                <button
                  type="button"
                  className="brand-chip"
                  key={name}
                  role="checkbox"
                  aria-checked={brand === name}
                  aria-description={kind === "pens" ? `${brandCounts.get(name)} matching pens` : undefined}
                  onClick={() => {
                    const nextBrand = name === brand ? "" : name;
                    setBrand(nextBrand);
                    if (nextBrand && editions.get(inkCollection)?.brand !== nextBrand) {
                      setInkCollection("");
                    }
                    setSelected("");
                  }}
                >
                  <span className="brand-check" aria-hidden="true">
                    <Icon name="check" />
                  </span>
                  {name}
                  {kind === "pens" && (
                    <span className="brand-count" aria-hidden="true">
                      {brandCounts.get(name)}
                    </span>
                  )}
                </button>
              ))}
            </div>
            {canExpandBrands && (
              <div className="brand-filter-tools">
                <button
                  type="button"
                  className="brand-expand"
                  aria-expanded={showAllBrands}
                  aria-controls={`brands-${kind}`}
                  onClick={() => setShowAllBrands(!showAllBrands)}
                >
                  {showAllBrands
                    ? "Fewer brands"
                    : `More brands (${brands.length - visibleBrands.length})`}
                </button>
                {clearFiltersButton}
              </div>
            )}
          </div>
          {kind === "inks" && (
            <div className="ink-browse-controls">
              <div>
                <label htmlFor="ink-collection-filter">Collection</label>
                <select
                  id="ink-collection-filter"
                  value={inkCollection}
                  onChange={(event) => {
                    setInkCollection(event.target.value);
                    setSelected("");
                  }}
                >
                  <option value="">All collections</option>
                  {editionOptions.map(([key, ink]) => (
                    <option key={key} value={key}>
                      {brand ? ink.collection : `${ink.brand} · ${ink.collection}`}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ink-sort">Sort by</label>
                <select
                  id="ink-sort"
                  value={inkSort}
                  onChange={(event) => {
                    const sort = inkSorts.find(([key]) => key === event.target.value);
                    if (sort) setInkSort(sort[0]);
                  }}
                >
                  {inkSorts.map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <XStack
            className="collection-filter-summary"
            justifyContent="space-between"
            alignItems="center"
            gap={12}
            flexWrap="wrap"
          >
            <Muted role="status">
              {resultCount} {resultCount === 1 ? kind.slice(0, -1) : kind} shown
            </Muted>
            {!canExpandBrands && clearFiltersButton}
            <label className="archive-filter">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(event) => {
                  setIncludeArchived(event.target.checked);
                  setSelected("");
                }}
              />
              Include archived
            </label>
          </XStack>
          <div className="collection-list">
            {kind === "pens"
              ? pens.map((p) => {
                  const fill = currentFill(p.id);
                  return (
                    <Action
                      className="collection-row"
                      key={p.id}
                      aria-pressed={selected === p.id}
                      onPress={() => setSelected(p.id)}
                    >
                      <div className="pen-row-content">
                        <PenIdentity pen={p} />
                        {fill.length > 0 && (
                          <span className="pen-row-fill">
                            <span className="visually-hidden">Current ink: </span>
                            {fill.map((ink) => (
                              <span className="pen-row-ink" key={ink.id}>
                                <span
                                  className="pen-row-swatch"
                                  aria-hidden="true"
                                  style={{ backgroundColor: getSwatch(ink)?.hex }}
                                />
                                {inkLabel(ink)}
                              </span>
                            ))}
                          </span>
                        )}
                      </div>
                      <span className="pen-statuses">
                        {p.archived && (
                          <span className="status status-neutral">Archived</span>
                        )}
                        <FillStatus entry={model.latest.get(p.id)} />
                        {p.needsRefill && (
                          <span className="status status-red">
                            <Icon name="refill" /> Queued for refill
                          </span>
                        )}
                      </span>
                    </Action>
                  );
                })
              : inks.map((i) => (
                  <Action
                    className="collection-row"
                    key={i.id}
                    aria-pressed={selected === i.id}
                    onPress={() => setSelected(i.id)}
                  >
                    <span
                      className="reference-swatch"
                      style={{
                        backgroundColor: getSwatch(i)?.hex || "#e2e2e5",
                      }}
                    />
                    <span className="ink-row-content">
                      <InkIdentity ink={i} />
                      {i.reference?.properties.length ? (
                        <span className="ink-row-properties">
                          {i.reference.properties.join(" · ")}
                        </span>
                      ) : null}
                    </span>
                  </Action>
                ))}
            {!(kind === "pens" ? pens.length : inks.length) && (
              <div className="collection-empty">
                <strong>
                  No {kind} match{brand ? ` ${brand}` : ""}
                  {query ? ` and “${query}”` : ""}.
                </strong>
                <Muted>
                  {inkedOnly
                    ? "Try another brand or turn off Currently inked to see all pens."
                    : "Try a different search or clear the filters."}
                </Muted>
                <Action onPress={resetFilters}>Clear filters</Action>
              </div>
            )}
          </div>
        </YStack>
      )}
      <SidebarCard
        className="reference-detail"
        title={
          !item ? (
            `Select ${kind === "pens" ? "a pen" : "an ink"}`
          ) : pen ? (
            <>
              <span className="object-brand">{pen.brand}</span> {pen.model}
            </>
          ) : (
            ink!.name
          )
        }
        subtitle={
          !item ? (
            "Browse the collection to open its reference."
          ) : pen ? (
            <PenDetails pen={pen} />
          ) : (
            <InkDetails ink={ink!} />
          )
        }
        accent={ink ? swatch?.hex || "#e2e2e5" : undefined}
      >
        {item && (
          <>
            {item.favorite && (
              <Text className="status status-green">★ Favorite</Text>
            )}
            {item.archived && <Muted>Archived</Muted>}
            {pen && (
              <SidebarSection title="Current fill">
                {entry ? (
                  <>
                    <InkColors
                      inks={
                        isCleaning(entry)
                          ? []
                          : entry.inkIds.map((id) => model.inkById.get(id)!)
                      }
                    />
                    {entry.notPure && (
                      <span className="status status-neutral">
                        Residual ink
                      </span>
                    )}
                    <SidebarFacts
                      items={[
                        {
                          label: isCleaning(entry) ? "Cleaned" : "Filled",
                          value: <DateStamp value={entry.date} />,
                        },
                        {
                          label: "Last written",
                          value: lastWritten ? (
                            <DateStamp value={lastWritten.writtenOn} />
                          ) : (
                            "Not recorded"
                          ),
                        },
                      ]}
                    />
                  </>
                ) : (
                  <Muted>No refill recorded</Muted>
                )}
                <SidebarActions>
                  {entry && !isCleaning(entry) && (
                    <Action onPress={() => onHistory(entry)}>
                      <Icon name="history" /> View history
                    </Action>
                  )}
                  {collection.canEdit && !pen.archived && (
                    <Action onPress={() => onRefill(pen.id)}>
                      <Icon name="plus" /> Log refill
                    </Action>
                  )}
                </SidebarActions>
              </SidebarSection>
            )}
            {pen && (
              <SidebarSection title="Refill queue">
                <Muted>
                  {pen.needsRefill
                    ? "Queued for refill"
                    : "Not queued for refill"}
                </Muted>
                <Muted>
                  Queueing plans a future refill. It does not change the current
                  fill.
                </Muted>
                <RefillNeededAction pen={pen} />
              </SidebarSection>
            )}
            {pen && <PenArchiveAction pen={pen} />}
            {ink && (
              <SidebarSection title="Currently in">
                {model.currentPens(ink.id).length ? (
                  model.currentPens(ink.id).map((p) => (
                    <div className="sidebar-pen" key={p.id}>
                      <PenSummary pen={p} />
                      <RefillNeededAction pen={p} />
                    </div>
                  ))
                ) : (
                  <Muted>No currently inked pens.</Muted>
                )}
              </SidebarSection>
            )}
            {item.details && (
              <SidebarSection title="Details">
                <Text className="reference-prose">{item.details}</Text>
              </SidebarSection>
            )}
            {reference && (
              <SidebarSection title="Reference">
                <dl className="reference-facts">
                  {Object.entries({
                    "Product code": reference.productCode,
                    "Name origin":
                      reference.nameOrigin &&
                      `${reference.nameOrigin.japanese} · ${reference.nameOrigin.reading} · ${reference.nameOrigin.meaning}`,
                    Inspiration: [
                      reference.inspiration.author,
                      reference.inspiration.work,
                      reference.inspiration.series,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                    Properties: [
                      ...reference.properties,
                      ...(reference.colorGuideProperties || []),
                    ].join(", "),
                    Glitter: reference.glitterColors.join(", "),
                    Origin: reference.countryOfOrigin,
                    Edition: [
                      reference.edition,
                      reference.limitedEdition ? "Limited edition" : "",
                      reference.exclusiveTo,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                    Notes: reference.notes?.join("\n"),
                  })
                    .filter(([, value]) => value)
                    .map(([key, value]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  {reference.writing && (
                    <div>
                      <dt>Writing reference</dt>
                      <dd>
                        {reference.writing.flow} flow ·{" "}
                        {reference.writing.shading} shading ·{" "}
                        {reference.writing.sheen} sheen ·{" "}
                        {reference.writing.dryTimeSeconds}s dry time
                        <br />
                        {reference.writing.waterResistance} water resistance ·{" "}
                        {reference.writing.shimmer ? "Shimmer" : "No shimmer"}
                        <br />
                        Tested with {reference.writing.testPen} on{" "}
                        {reference.writing.testPaper}.{" "}
                        <a
                          href={reference.writing.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Source ↗
                        </a>
                      </dd>
                    </div>
                  )}
                </dl>
              </SidebarSection>
            )}
            {!!item.sources?.length && (
              <SidebarSection title="Sources">
                {item.sources.map((s, index) => (
                  <a
                    key={`${s.url}-${index}`}
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {s.label} ↗
                  </a>
                ))}
              </SidebarSection>
            )}
            {swatch?.url && (
              <a href={swatch.url} target="_blank" rel="noreferrer">
                Swatch reference ↗
              </a>
            )}
          </>
        )}
      </SidebarCard>
    </div>
  );
}
