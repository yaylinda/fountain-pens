import {
  SidebarCard,
  SidebarSection,
  SidebarFacts,
  SidebarActions,
} from "./desk/Sidebar";
import { PaletteSelection } from "./desk/PaletteSelection";
import { useMobilePalette } from "./hooks/useMobilePalette";
import { RefillNeededAction } from "./desk/RefillNeededAction";
import { InkColors } from "./desk/InkColors";
import { PaletteSelector } from "./desk/PaletteSelector";
import { useCommand } from "./desk/useCommand";
import { useEffect, useState } from "react";
import { H1, Input, Text, XStack, YStack, toast } from "tamagui";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useCollection } from "./hooks/useCollection";
import {
  saveNamedPalette,
  deleteNamedPalette,
  saveWritingLog,
} from "./services/dataService";
import {
  reconcilePalette,
  currentlyInkedColors,
  movePalette,
  type DeskArrangement,
} from "./lib/deskPalette";
import {
  getSwatch,
  inkLabel,
  today,
  isCleaning,
  type JournalEntry,
} from "./lib/collection";
import type { Ink } from "./models/types";
import { Action, Primary, Muted, Panel, Failure, Modal } from "./desk/ui";
import { CollectionView } from "./desk/CollectionView";
import { PaletteMenu } from "./desk/PaletteMenu";
import {
  PenIdentity,
  PenSummary,
  PenFillBadges,
  InkDetails,
  DateStamp,
} from "./desk/Identity";
import { Icon } from "./desk/Icon";
import { PaletteCreate } from "./desk/PaletteCreate";
import { Access } from "./desk/Access";
import { RefillEditor, WritingEditor } from "./desk/Editors";
function Swatch({
  ink,
  selected,
  editing,
  select,
  omit,
  openInk,
}: {
  ink: Ink;
  selected: boolean;
  editing: boolean;
  select: () => void;
  omit: () => void;
  openInk: (id: string) => void;
}) {
  const sort = useSortable({ id: ink.id, disabled: !editing });
  const color = getSwatch(ink)?.hex || "#e2e2e5";
  return (
    <YStack
      ref={(node) => sort.setNodeRef(node as HTMLElement | null)}
      style={{
        transform: CSS.Transform.toString(sort.transform),
        transition: sort.transition,
      }}
      gap={5}
      minWidth={0}
      width="100%"
      alignItems="stretch"
    >
      <div className="swatch-card">
        <Action
          className="desk-swatch"
          width="100%"
          position="relative"
          aria-label={inkLabel(ink)}
          aria-pressed={selected}
          onPress={select}
          height="auto"
          padding={0}
          borderWidth={0}
          borderColor="white"
          backgroundColor={color}
        >
          <span className="swatch-face">
            <strong
              className="swatch-ink-name swatch-name-spacer"
              aria-hidden="true"
            >
              {ink.name}
            </strong>
            <span className="swatch-sample-lines" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </span>
        </Action>
        <a
          className="swatch-detail-link swatch-ink-name"
          href={`#desk?ink=${encodeURIComponent(ink.id)}`}
          aria-label={`View ink details: ${inkLabel(ink)}`}
          title={`View ink details: ${inkLabel(ink)}`}
          onClick={(event) => {
            if (
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              event.preventDefault();
              openInk(ink.id);
            }
          }}
        >
          {ink.name}
        </a>
      </div>
      <InkDetails ink={ink} />
      {editing && (
        <div className="swatch-edit-controls">
          <button
            type="button"
            className="drag-handle"
            ref={sort.setActivatorNodeRef}
            {...sort.attributes}
            {...sort.listeners}
            aria-label={`Move ${inkLabel(ink)}`}
          >
            <Icon name="grip" />
            <span>Drag</span>
          </button>
          <button
            type="button"
            className="swatch-omit"
            aria-label={`Omit ${inkLabel(ink)}`}
            onClick={omit}
          >
            <Icon name="minus" />
          </button>
        </div>
      )}
    </YStack>
  );
}
const views = {
  desk: "My desk",
  inks: "Inks",
  pens: "Pens",
  refills: "Refills",
};
type View = keyof typeof views;
const readView = () => {
  const hash = location.hash.slice(1).split("?")[0];
  const key = hash === "activity" || hash === "queue" ? "refills" : hash;
  return (key in views ? key : "desk") as View;
};

const readInkDetail = () =>
  new URLSearchParams(location.hash.split("?")[1] || "").get("ink") || "";

const readInkedPens = () =>
  readView() === "pens" &&
  new URLSearchParams(location.hash.split("?")[1] || "").get("status") === "inked";

export function App() {
  const { collection, model, loading, error, warning, retry } = useCollection();
  const [view, setView] = useState<View>(readView);
  const [inkDetail, setInkDetail] = useState(readInkDetail);
  const [inkedPens, setInkedPens] = useState(readInkedPens);
  useEffect(() => {
    const navigate = () => {
      setView(readView());
      setInkDetail(readInkDetail());
      setInkedPens(readInkedPens());
      setSelected(
        history.state?.paletteSelection || history.state?.selectedInk || "",
      );
    };
    window.addEventListener("hashchange", navigate);
    window.addEventListener("popstate", navigate);
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("popstate", navigate);
    };
  }, []);
  useEffect(() => {
    document.title = `Fountain Pens · ${views[view]}`;
  }, [view]);
  const mobilePalette = useMobilePalette();
  const [lastSelected, setLastSelected] = useState("");
  const [selectedPen, setSelectedPen] = useState("");
  const [selected, setSelected] = useState(""),
    [paletteId, setPaletteId] = useState("");
  const [draft, setDraft] = useState<
    (Omit<DeskArrangement, "id"> & { id: string | null }) | null
  >(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dialog, setDialog] = useState<
    | { kind: "refill"; penId?: string; entry?: JournalEntry }
    | { kind: "writing"; entry: JournalEntry }
    | null
  >(null);
  const command = useCommand();
  const canEdit = !!collection.canEdit;
  const currentInks = currentlyInkedColors(collection.inks, model);
  const currentIds = new Set(currentInks.map((ink) => ink.id));
  const palettes = model.palettes.length
    ? model.palettes
    : model.palette.length
      ? [{ id: "default", name: "My palette", items: model.palette }]
      : [];
  const palette = palettes.find((p) => p.id === paletteId);
  const editing = canEdit && !!draft;
  const items = reconcilePalette(
    editing ? draft.items : palette?.items || [],
    currentInks,
  );
  const visible = items.filter(
    (item) => !item.omitted && currentIds.has(item.inkId),
  );
  const selectionOpen = visible.some((item) => item.inkId === selected);
  const activeInk = model.inkById.get(selected || lastSelected);
  const activePens = activeInk ? model.currentPens(activeInk.id) : [];
  const activePenId = activePens.some((p) => p.id === selectedPen)
    ? selectedPen
    : activePens[0]?.id;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const closeSelection = () => {
    if (history.state?.paletteSelection) history.back();
    else {
      document
        .querySelector<HTMLButtonElement>('.desk-swatch[aria-pressed="true"]')
        ?.focus({ preventScroll: true });
      history.replaceState({ ...history.state, selectedInk: "" }, "");
      setSelected("");
    }
  };
  const openInk = (id: string) => {
    history.replaceState({ ...history.state, selectedInk: selected }, "");
    history.pushState(
      { ...history.state, inkDetail: true },
      "",
      `#desk?ink=${encodeURIComponent(id)}`,
    );
    setInkDetail(id);
  };
  const closeInk = () => {
    if (history.state?.inkDetail) history.back();
    else {
      history.replaceState(null, "", "#desk");
      setInkDetail("");
    }
  };
  const begin = (mode: "edit" | "copy") => {
    if (!palette) return;
    setConfirmDelete(false);
    setDraft({
      id: mode === "edit" ? palette.id : null,
      name:
        mode === "copy" ? `${palette.name} copy`.slice(0, 80) : palette.name,
      items: reconcilePalette(palette.items, currentInks),
    });
  };
  return (
    <div className="desk-shell" data-view={view}>
      <a
        className="desk-skip"
        href="#desk-main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("desk-main")?.focus();
        }}
      >
        Skip to desk
      </a>
      <header className="desk-rail">
        <Text fontFamily="pixel" fontSize={24}>
          FOUNTAIN <span style={{ color: "#ec5b4c" }}>P</span>
          <span style={{ color: "#38a169" }}>E</span>
          <span style={{ color: "#1686ed" }}>N</span>
          <span className="brand-mark">S</span>
        </Text>
        <div className="header-access">
          <Access canEdit={canEdit} />
        </div>
        <nav className="desk-rail-nav" aria-label="Collection">
          {Object.entries(views).map(([key, title]) => (
            <a
              key={key}
              href={`#${key}`}
              aria-current={view === key ? "page" : undefined}
              className={view === key ? "nav-active" : ""}
            >
              {title}
            </a>
          ))}
        </nav>
      </header>
      <main id="desk-main" className="desk-main" tabIndex={-1}>
        <XStack
          className="page-heading"
          alignItems="center"
          justifyContent="space-between"
          flexWrap="wrap"
          gap={16}
          marginBottom={28}
        >
          <YStack gap={8} width="100%">
            <XStack
              alignItems="center"
              justifyContent="space-between"
              flexWrap="wrap"
              gap={24}
            >
              <H1 fontWeight="700" fontSize={34} lineHeight="42px">
                {views[view]}
                <span className="brand-mark">_</span>
              </H1>
              {canEdit &&
                !loading &&
                !error &&
                (view === "desk" || view === "refills") && (
                  <XStack
                    gap={8}
                    flexWrap="wrap"
                    alignItems="center"
                    justifyContent="flex-end"
                    marginLeft="auto"
                  >
                    {view === "desk" && (
                      <Primary
                        disabled={command.busy}
                        onPress={() => setCreating(true)}
                      >
                        <Icon name="plus" /> New palette
                      </Primary>
                    )}
                    {view === "refills" && (
                      <Primary
                        borderColor="#f3d51b"
                        onPress={() => setDialog({ kind: "refill" })}
                      >
                        <Icon name="plus" /> Log refill
                      </Primary>
                    )}
                  </XStack>
                )}
            </XStack>
            <div className="page-caption">
              {view === "desk" ? (
                <>
                  <a href="#pens?status=inked" className="inked-shortcut">
                    <Icon name="ink" />
                    <span>
                      <strong>{model.inked.length}</strong> inked pens
                    </span>
                    <span aria-hidden="true">→</span>
                  </a>
                  <span className="summary-secondary">
                    <strong>{currentInks.length}</strong> ink colors
                  </span>
                </>
              ) : view === "refills" ? (
                <>
                  <span>
                    <strong>{model.journal.length}</strong> refill logs
                  </span>
                  <span className="summary-secondary">Newest first</span>
                </>
              ) : view === "pens" ? (
                <>
                  <span>
                    <strong>{model.activePens.length}</strong> pens
                  </span>
                  <span className="summary-secondary">
                    <strong>{model.inked.length}</strong> currently inked
                  </span>
                </>
              ) : (
                <>
                  <span>
                    <strong>
                      {collection.inks.filter((i) => !i.archived).length}
                    </strong>{" "}
                    inks
                  </span>
                  <span className="summary-secondary">
                    <strong>{currentInks.length}</strong> currently in use
                  </span>
                </>
              )}
            </div>
          </YStack>
        </XStack>
        {loading ? (
          <Muted role="status">Loading collection…</Muted>
        ) : error ? (
          <Panel>
            <Failure error={error} />
            <Action onPress={() => void retry()}>Retry connection</Action>
          </Panel>
        ) : (
          <>
            <Failure error={warning} />
            <Failure error={command.error} />
            {(view === "pens" || view === "inks") && (
              <CollectionView
                key={view}
                kind={view}
                inkedOnly={inkedPens}
                onInkedOnlyChange={(enabled) => {
                  setInkedPens(enabled);
                  history.replaceState(
                    history.state,
                    "",
                    enabled ? "#pens?status=inked" : "#pens",
                  );
                }}
                onRefill={(penId) => setDialog({ kind: "refill", penId })}
                onHistory={(entry) => setDialog({ kind: "writing", entry })}
                collection={collection}
                model={model}
              />
            )}
            {view === "desk" && (
              <div className="desk-workbench">
                <YStack gap={20}>
                  <div className="palette-controls">
                    <label
                      className="visually-hidden"
                      htmlFor={editing ? "palette-name" : "saved-palette"}
                    >
                      {editing
                        ? draft.id
                          ? "Edit palette"
                          : "New palette"
                        : "Saved palette"}
                    </label>
                    <div className="palette-toolbar">
                      {editing ? (
                        <div className="palette-choice">
                          <Input
                            id="palette-name"
                            maxLength={80}
                            value={draft.name}
                            disabled={command.busy}
                            onChangeText={(name) =>
                              setDraft({ ...draft, name })
                            }
                          />
                        </div>
                      ) : (
                        <PaletteSelector
                          value={palette?.id || ""}
                          palettes={palettes}
                          disabled={command.busy}
                          onChange={(id) => {
                            setPaletteId(id);
                            setSelected("");
                            setConfirmDelete(false);
                          }}
                        />
                      )}
                      {canEdit && (
                        <XStack
                          className="palette-actions"
                          role="group"
                          aria-label="Palette actions"
                          gap={8}
                          flexWrap="wrap"
                          alignItems="center"
                        >
                          {editing ? (
                            <>
                              <Action
                                backgroundColor="#226943"
                                color="white"
                                borderColor="#226943"
                                disabled={command.busy || !draft.name.trim()}
                                onPress={() =>
                                  void command.run(
                                    async () => {
                                      const saved = await saveNamedPalette(
                                        draft.id,
                                        draft.name.trim(),
                                        items,
                                      );
                                      setPaletteId(saved.id);
                                    },
                                    () => {
                                      setDraft(null);
                                      toast.success(
                                        draft.id
                                          ? "Palette saved"
                                          : "Palette created",
                                      );
                                    },
                                  )
                                }
                              >
                                {command.busy ? "Saving…" : "Save"}
                              </Action>
                              <Action
                                backgroundColor="transparent"
                                borderColor="transparent"
                                disabled={command.busy}
                                onPress={() => setDraft(null)}
                              >
                                Cancel
                              </Action>
                            </>
                          ) : palette ? (
                            <PaletteMenu
                              key={palette.id}
                              name={palette.name}
                              disabled={command.busy}
                              edit={() => begin("edit")}
                              duplicate={() => begin("copy")}
                              remove={() => setConfirmDelete(true)}
                            />
                          ) : null}
                        </XStack>
                      )}
                    </div>
                  </div>
                  {confirmDelete && canEdit && palette && (
                    <Panel>
                      <Text>Delete “{palette.name}”?</Text>
                      <XStack gap={8}>
                        <Action
                          className="action-danger"
                          disabled={command.busy}
                          onPress={() =>
                            void command.run(
                              () => deleteNamedPalette(palette.id),
                              () => {
                                setConfirmDelete(false);
                                setPaletteId("");
                                toast.success("Palette deleted");
                              },
                            )
                          }
                        >
                          Confirm delete
                        </Action>
                        <Action onPress={() => setConfirmDelete(false)}>
                          Keep palette
                        </Action>
                      </XStack>
                    </Panel>
                  )}
                  {editing && (
                    <div className="palette-bulk">
                      <Action
                        disabled={command.busy || !visible.length}
                        onPress={() =>
                          setDraft({
                            ...draft,
                            items: items.map((i) =>
                              currentIds.has(i.inkId)
                                ? { ...i, omitted: true }
                                : i,
                            ),
                          })
                        }
                      >
                        <Icon name="minus" /> Omit all
                      </Action>
                      <Action
                        disabled={
                          command.busy ||
                          !items.some(
                            (i) => i.omitted && currentIds.has(i.inkId),
                          )
                        }
                        onPress={() =>
                          setDraft({
                            ...draft,
                            items: items.map((i) =>
                              currentIds.has(i.inkId)
                                ? { ...i, omitted: false }
                                : i,
                            ),
                          })
                        }
                      >
                        <Icon name="restore" /> Restore all
                      </Action>
                    </div>
                  )}
                  <DndContext
                    sensors={sensors}
                    onDragEnd={({ active, over }) => {
                      if (editing && !command.busy && over)
                        setDraft({
                          ...draft,
                          items: movePalette(
                            items,
                            String(active.id),
                            String(over.id),
                          ),
                        });
                    }}
                  >
                    <SortableContext
                      items={visible.map((item) => item.inkId)}
                      strategy={rectSortingStrategy}
                    >
                      <div className="desk-swatches">
                        {visible.map((item) => (
                          <Swatch
                            openInk={openInk}
                            key={item.inkId}
                            ink={model.inkById.get(item.inkId)!}
                            selected={
                              selectionOpen && activeInk?.id === item.inkId
                            }
                            select={() => {
                              if (
                                mobilePalette &&
                                !history.state?.paletteSelection
                              ) {
                                history.replaceState(
                                  { ...history.state, selectedInk: "" },
                                  "",
                                );
                                history.pushState(
                                  {
                                    ...history.state,
                                    paletteSelection: item.inkId,
                                  },
                                  "",
                                );
                              } else if (history.state?.paletteSelection)
                                history.replaceState(
                                  {
                                    ...history.state,
                                    paletteSelection: item.inkId,
                                  },
                                  "",
                                );
                              setLastSelected(item.inkId);
                              setSelected(item.inkId);
                            }}
                            editing={editing && !command.busy}
                            omit={() =>
                              editing &&
                              setDraft({
                                ...draft,
                                items: items.map((i) =>
                                  i.inkId === item.inkId
                                    ? { ...i, omitted: true }
                                    : i,
                                ),
                              })
                            }
                          />
                        ))}
                      </div>
                    </SortableContext>
                  </DndContext>
                  {!visible.length && (
                    <Muted>
                      {currentInks.length
                        ? "No colors in this palette."
                        : "No currently inked pens."}
                    </Muted>
                  )}
                  {editing &&
                    items.some((i) => i.omitted && currentIds.has(i.inkId)) && (
                      <YStack gap={8}>
                        <Muted>Omitted colors</Muted>
                        <XStack gap={6} flexWrap="wrap">
                          {items
                            .filter((i) => i.omitted && currentIds.has(i.inkId))
                            .map((item) => (
                              <Action
                                key={item.inkId}
                                disabled={command.busy}
                                onPress={() =>
                                  setDraft({
                                    ...draft,
                                    items: items.map((i) =>
                                      i.inkId === item.inkId
                                        ? { ...i, omitted: false }
                                        : i,
                                    ),
                                  })
                                }
                              >
                                <Icon name="restore" />
                                <span className="restore-label">Restore</span>
                                <span
                                  className="restore-swatch"
                                  style={{
                                    background:
                                      getSwatch(model.inkById.get(item.inkId)!)
                                        ?.hex || "#e2e2e5",
                                  }}
                                />
                                <strong>
                                  {model.inkById.get(item.inkId)?.name}
                                </strong>
                              </Action>
                            ))}
                        </XStack>
                      </YStack>
                    )}
                </YStack>
                <PaletteSelection
                  inkName={activeInk?.name || "Ink details"}
                  mobile={mobilePalette}
                  open={selectionOpen}
                  close={closeSelection}
                >
                  <SidebarCard
                    title={activeInk?.name || "No ink selected"}
                    subtitle={activeInk && <InkDetails ink={activeInk} />}
                    accent={
                      activeInk
                        ? getSwatch(activeInk)?.hex || "#ddd"
                        : undefined
                    }
                    action={
                      activeInk && (
                        <Action
                          flexShrink={0}
                          aria-label={mobilePalette ? "Close" : "Deselect ink"}
                          onPress={() => {
                            closeSelection();
                          }}
                        >
                          <Icon name="close" />
                        </Action>
                      )
                    }
                  >
                    {activeInk ? (
                      <>
                        <Action onPress={() => openInk(activeInk.id)}>
                          <Icon name="view" /> View ink
                        </Action>
                        {activePens.length > 1 && (
                          <YStack gap={6}>
                            {activePens.map((pen) => (
                              <Action
                                key={pen.id}
                                height="auto"
                                minHeight={38}
                                padding={8}
                                justifyContent="flex-start"
                                aria-pressed={pen.id === activePenId}
                                onPress={() => setSelectedPen(pen.id)}
                              >
                                <span className="pen-choice-info">
                                  <PenSummary pen={pen} />
                                  <PenFillBadges
                                    queued={pen.needsRefill}
                                    residual={model.latest.get(pen.id)?.notPure}
                                  />
                                </span>
                              </Action>
                            ))}
                          </YStack>
                        )}
                        {activePens
                          .filter((pen) => pen.id === activePenId)
                          .map((pen) => {
                            const entry = model.latest.get(pen.id)!;
                            const logs = model.writingLogs
                              .filter((log) => log.refillId === entry.id)
                              .sort((a, b) =>
                                b.writtenOn.localeCompare(a.writtenOn),
                              );
                            const used = logs.some(
                              (log) => log.writtenOn === today(),
                            );
                            return (
                              <div
                                key={pen.id}
                                className="selected-pen-details"
                              >
                                {activePens.length === 1 && (
                                  <div className="pen-choice-info">
                                    <PenSummary pen={pen} />
                                    <PenFillBadges
                                      queued={pen.needsRefill}
                                      residual={entry.notPure}
                                    />
                                  </div>
                                )}
                                <SidebarSection>
                                  <SidebarFacts
                                    items={[
                                      {
                                        label: "Filled",
                                        value: <DateStamp value={entry.date} />,
                                      },
                                      {
                                        label: "Last written",
                                        value: logs[0] ? (
                                          <DateStamp
                                            value={logs[0].writtenOn}
                                          />
                                        ) : (
                                          "Not recorded"
                                        ),
                                      },
                                    ]}
                                  />
                                  {entry.inkIds.length > 1 && (
                                    <Muted>
                                      Mix:{" "}
                                      {entry.inkIds
                                        .map((id) =>
                                          inkLabel(model.inkById.get(id)),
                                        )
                                        .join(" + ")}
                                    </Muted>
                                  )}

                                  <SidebarActions>
                                    {canEdit &&
                                      (used ? (
                                        <div
                                          className="writing-complete"
                                          role="status"
                                        >
                                          <Icon name="check" /> Writing logged
                                          today
                                        </div>
                                      ) : (
                                        <Primary
                                          disabled={
                                            command.busy || used || !entry.id
                                          }
                                          onPress={() =>
                                            void command.run(
                                              () =>
                                                saveWritingLog(
                                                  entry.id!,
                                                  today(),
                                                ),
                                              () =>
                                                toast.success(
                                                  "Writing day saved",
                                                ),
                                            )
                                          }
                                        >
                                          <Icon name="edit" /> Log writing today
                                        </Primary>
                                      ))}
                                    <Action
                                      aria-label="View writing history"
                                      onPress={() =>
                                        setDialog({
                                          kind: "writing",
                                          entry,
                                        })
                                      }
                                    >
                                      <Icon name="history" /> View history
                                    </Action>
                                    {canEdit && (
                                      <div
                                        className="sidebar-refill-actions"
                                        role="group"
                                        aria-label="Refill actions"
                                      >
                                        <Action
                                          onPress={() =>
                                            setDialog({
                                              kind: "refill",
                                              penId: pen.id,
                                            })
                                          }
                                        >
                                          <Icon name="plus" /> Log refill
                                        </Action>
                                        <RefillNeededAction pen={pen} />
                                      </div>
                                    )}
                                  </SidebarActions>
                                </SidebarSection>
                              </div>
                            );
                          })}
                        {!activePens.length && (
                          <Muted>No current pens use this ink.</Muted>
                        )}
                      </>
                    ) : (
                      <Muted>Select a color to see its pens.</Muted>
                    )}
                  </SidebarCard>
                </PaletteSelection>
              </div>
            )}
          </>
        )}
        {view === "refills" && !loading && !error && (
          <div className="refills-layout">
            <section
              className="activity-view"
              aria-label="Refill and cleaning history"
            >
              <YStack gap={0}>
                {model.journal.map((entry) => (
                  <div className="activity-entry" key={entry.id || entry.index}>
                    <div className="activity-heading">
                      <PenIdentity pen={model.penById.get(entry.penId)!} />
                      <DateStamp value={entry.date} />
                    </div>
                    <div className="activity-content">
                      <div className="activity-inks">
                        <InkColors
                          inks={
                            isCleaning(entry)
                              ? []
                              : entry.inkIds.map((id) => model.inkById.get(id)!)
                          }
                          compact
                        />
                        {entry.notPure && (
                          <span className="status status-neutral">
                            Residual ink
                          </span>
                        )}
                      </div>
                      {entry.notes && <Muted>{entry.notes}</Muted>}
                    </div>
                    <div className="activity-actions">
                      {!isCleaning(entry) && (
                        <button
                          type="button"
                          onClick={() => setDialog({ kind: "writing", entry })}
                        >
                          <Icon name="history" /> View writing history
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setDialog({ kind: "refill", entry })}
                        >
                          <Icon name="edit" /> Edit log
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </YStack>
            </section>
            <aside className="queue-view" aria-label="Refill queue">
              <SidebarCard
                title="Refill queue"
                subtitle="Pens chosen for a future refill, whether still inked or cleaned and empty."
              >
                {model.activePens
                  .filter((p) => p.needsRefill)
                  .map((p) => {
                    const last = model.latest.get(p.id);
                    return (
                      <SidebarSection key={p.id}>
                        <PenIdentity pen={p} />
                        <Muted>Current fill</Muted>
                        {last ? (
                          <>
                            <InkColors
                              inks={
                                isCleaning(last)
                                  ? []
                                  : last.inkIds.map(
                                      (id) => model.inkById.get(id)!,
                                    )
                              }
                            />
                            <SidebarFacts
                              items={[
                                {
                                  label: isCleaning(last)
                                    ? "Cleaned"
                                    : "Last filled",
                                  value: <DateStamp value={last.date} />,
                                },
                              ]}
                            />
                          </>
                        ) : (
                          <Muted>No refill recorded</Muted>
                        )}
                        {canEdit && (
                          <SidebarActions>
                            <Action
                              onPress={() =>
                                setDialog({ kind: "refill", penId: p.id })
                              }
                            >
                              <Icon name="refill" /> Fill this pen
                            </Action>
                            <RefillNeededAction pen={p} />
                          </SidebarActions>
                        )}
                      </SidebarSection>
                    );
                  })}
                {!model.activePens.some((p) => p.needsRefill) && (
                  <Muted>
                    No pens queued for refill. Add a pen from its details in
                    Pens.
                  </Muted>
                )}
              </SidebarCard>
            </aside>
          </div>
        )}
      </main>
      {inkDetail && !loading && (
        <Modal
          title="Ink details"
          close={closeInk}
          className="ink-detail-dialog"
        >
          {model.inkById.has(inkDetail) ? (
            <CollectionView
              key={inkDetail}
              kind="inks"
              detailId={inkDetail}
              collection={collection}
              model={model}
              onRefill={(penId) => setDialog({ kind: "refill", penId })}
              onHistory={(entry) => setDialog({ kind: "writing", entry })}
            />
          ) : (
            <Muted>This ink is no longer available.</Muted>
          )}
        </Modal>
      )}
      {creating && canEdit && (
        <PaletteCreate
          items={reconcilePalette([], currentInks)}
          hasUnsavedChanges={
            !!draft &&
            (draft.id === null ||
              draft.name !== palette?.name ||
              JSON.stringify(items) !==
                JSON.stringify(
                  reconcilePalette(palette?.items || [], currentInks),
                ))
          }
          close={() => setCreating(false)}
          created={(saved) => {
            setPaletteId(saved.id);
            setDraft(saved);
            setConfirmDelete(false);
            setCreating(false);
          }}
        />
      )}
      {dialog?.kind === "refill" && canEdit && (
        <RefillEditor
          collection={collection}
          model={model}
          entry={dialog.entry}
          penId={dialog.penId}
          close={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "writing" && (
        <WritingEditor
          entry={dialog.entry}
          collection={collection}
          close={() => setDialog(null)}
        />
      )}
    </div>
  );
}
