import { useMemo, useState } from "react";
import type { SearchFilters as ApiSearchFilters } from "@/api/search.api";
import { useCommandPaletteStore } from "@/stores/command-palette.store";
import type { CommandPaletteActions } from "../types";
import {
  DEFAULT_SEARCH_FILTERS,
  buildSearchFacets,
  filterSearchResults,
  type SearchFilters,
  type SearchKindFilter,
} from "../utils/filters";
import { filterCommands, searchResultToCommand, type PaletteCommand } from "../utils/palette";
import { usePaletteCommands } from "./usePaletteCommands";
import { usePaletteSearch } from "./usePaletteSearch";

/** 命令面板编排：搜索结果（后端过滤 + 本地兜底）与动作命令合并 + 键盘导航 + 选择态。 */
export function useCommandPalette(repoPath: string | null, actions: CommandPaletteActions) {
  const open = useCommandPaletteStore((state) => state.open);
  const query = useCommandPaletteStore((state) => state.query);
  const selected = useCommandPaletteStore((state) => state.selected);
  const setQuery = useCommandPaletteStore((state) => state.setQuery);
  const moveSelection = useCommandPaletteStore((state) => state.moveSelection);
  const closePalette = useCommandPaletteStore((state) => state.closePalette);
  const [rawFilters, setRawFilters] = useState<SearchFilters>(DEFAULT_SEARCH_FILTERS);
  const actionCommands = usePaletteCommands(repoPath, actions);
  const apiFilters = useMemo<ApiSearchFilters>(() => ({
    kind: rawFilters.kind === "all" ? undefined : rawFilters.kind,
    directory: rawFilters.directory || undefined,
    tags: rawFilters.tag ? [rawFilters.tag] : undefined,
  }), [rawFilters.kind, rawFilters.directory, rawFilters.tag]);
  const { results, isSearching } = usePaletteSearch(open, repoPath, apiFilters);
  const facets = useMemo(() => buildSearchFacets(results), [results]);
  const filters = rawFilters;
  const filtered = useMemo(() => filterSearchResults(results, filters), [filters, results]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const trimmed = query.trim();
    const searchCommands = trimmed
      ? filtered.map((result) => searchResultToCommand(result, actions.onOpenNote, closePalette))
      : [];
    return [...searchCommands, ...filterCommands(actionCommands, trimmed)];
  }, [filtered, actionCommands, query, actions, closePalette]);

  const safeSelected = Math.min(selected, Math.max(commands.length - 1, 0));

  function handleKeyDown(event: React.KeyboardEvent) {
    handlePaletteKeyDown(event, commands, safeSelected, moveSelection, closePalette);
  }

  return {
    open,
    query,
    setQuery,
    commands,
    selected: safeSelected,
    isSearching,
    handleKeyDown,
    closePalette,
    searchFilters: filters,
    searchFacets: facets,
    filteredSearchCount: filtered.length,
    totalSearchCount: results.length,
    setSearchKind: (kind: SearchKindFilter) => setRawFilters((current) => ({ ...current, kind })),
    setSearchDirectory: (directory: string) => setRawFilters((current) => ({ ...current, directory })),
    setSearchTag: (tag: string) => setRawFilters((current) => ({ ...current, tag })),
  };
}

function handlePaletteKeyDown(
  event: React.KeyboardEvent,
  commands: PaletteCommand[],
  safeSelected: number,
  moveSelection: (delta: number, total: number) => void,
  closePalette: () => void,
): void {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    moveSelection(1, commands.length);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    moveSelection(-1, commands.length);
  } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
    event.preventDefault();
    commands[safeSelected]?.run();
  } else if (event.key === "Escape") {
    closePalette();
  }
}
