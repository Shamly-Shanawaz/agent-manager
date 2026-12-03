/**
 * Copyright (c) 2026, Choreo Labs LLC. (https://choreolabs.com).
 *
 * Choreo Labs LLC licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except
 * in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Divider,
  FormControlLabel,
  Stack,
  Typography,
} from "@wso2/oxygen-ui";
import { RefreshCw, Wrench } from "@wso2/oxygen-ui-icons-react";
import { StateNotice } from "@agent-management-platform/views";
import type { MCPProxyDefinition } from "@agent-management-platform/types";
import {
  countEntries,
  entryDescription,
  entryName,
  LISTING_KINDS,
  type ListingKind,
} from "../listing";

const KIND_LABEL: Record<ListingKind, string> = {
  tools: "Tools",
  resources: "Resources",
  prompts: "Prompts",
};

interface ListingToolsTabProps {
  definition: MCPProxyDefinition;
  onChange: (next: MCPProxyDefinition) => void;
  /**
   * What the MCP server serves now, to choose from. Without it (a server that isn't
   * deployed, or the read-only published view) the listing's own entries are shown.
   */
  serverDefinition?: MCPProxyDefinition;
  /** The MCP server now serves something different from the saved listing. */
  serverChanged: boolean;
  /** Replaces the listing's entries with what the server serves now. */
  onLoadFromServer: () => void;
  disabled: boolean;
}

type Row = {
  entry: Record<string, unknown>;
  name: string;
  selected: boolean;
  onServer: boolean;
};

/**
 * The rows of one kind: the server's entries in its order, then listed entries
 * the server no longer serves.
 */
function rowsOf(
  kind: ListingKind,
  definition: MCPProxyDefinition,
  serverDefinition: MCPProxyDefinition | undefined,
): Row[] {
  const listed = definition[kind] ?? [];
  if (!serverDefinition) {
    return listed.map((entry) => ({
      entry,
      name: entryName(entry),
      selected: true,
      onServer: true,
    }));
  }
  const listedByName = new Map(
    listed.map((entry) => [entryName(entry), entry]),
  );
  const served = serverDefinition[kind] ?? [];
  const servedNames = new Set(served.map(entryName));
  return [
    ...served.map((entry) => {
      const name = entryName(entry);
      // A listed entry keeps its own text until the listing is loaded from the server again.
      return {
        entry: listedByName.get(name) ?? entry,
        name,
        selected: listedByName.has(name),
        onServer: true,
      };
    }),
    ...listed
      .filter((entry) => !servedNames.has(entryName(entry)))
      .map((entry) => ({
        entry,
        name: entryName(entry),
        selected: true,
        onServer: false,
      })),
  ];
}

/**
 * The tools, resources and prompts the listing shows, chosen from what the MCP
 * server serves: one checkbox each, "select all" per kind. Entries the listing
 * has but the server no longer serves are marked; unticking one drops it.
 */
export function ListingToolsTab({
  definition,
  onChange,
  serverDefinition,
  serverChanged,
  onLoadFromServer,
  disabled,
}: ListingToolsTabProps) {
  const selectable = !!serverDefinition;
  const setKind = (kind: ListingKind, rows: Row[]) =>
    onChange({
      ...definition,
      [kind]: rows.filter((r) => r.selected).map((r) => r.entry),
    });

  const loadButton = (
    <Button
      variant="outlined"
      size="small"
      startIcon={<RefreshCw size={16} />}
      onClick={onLoadFromServer}
      disabled={disabled}
    >
      Load from the MCP server
    </Button>
  );

  const kinds = LISTING_KINDS.map((kind) => ({
    kind,
    rows: rowsOf(kind, definition, serverDefinition),
  })).filter(({ rows }) => rows.length > 0);

  return (
    <Stack spacing={2}>
      {selectable && (
        <Typography variant="body2" color="text.secondary">
          Choose the tools, resources and prompts of this MCP server to list on
          the portal.
        </Typography>
      )}
      {serverChanged && (
        <Alert severity="info" action={loadButton}>
          The MCP server&apos;s tools, resources or prompts have changed since
          this listing was made.
        </Alert>
      )}
      {kinds.length === 0 ? (
        <StateNotice
          icon={Wrench}
          compact
          contained={false}
          tone="warning"
          title="Nothing to list"
          description="A listing needs at least one tool, resource or prompt. Load them from the MCP server."
          actions={serverChanged ? undefined : loadButton}
        />
      ) : (
        <>
          {selectable && countEntries(definition) === 0 && (
            <Alert severity="warning">
              Select at least one tool, resource or prompt to publish.
            </Alert>
          )}
          {kinds.map(({ kind, rows }) => {
            const selected = rows.filter((r) => r.selected).length;
            return (
              <Box key={kind}>
                <Stack
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  useFlexGap
                  sx={{ mb: 1, flexWrap: "wrap" }}
                >
                  {selectable ? (
                    <FormControlLabel
                      sx={{ mr: 0 }}
                      control={
                        <Checkbox
                          size="small"
                          checked={selected === rows.length}
                          indeterminate={selected > 0 && selected < rows.length}
                          disabled={disabled}
                          onChange={(e) =>
                            setKind(
                              kind,
                              rows
                                // Select all ticks the server's entries and leaves entries
                                // it no longer serves as they are; clearing drops them all.
                                .filter((r) => r.onServer || (e.target.checked && r.selected))
                                .map((r) => ({
                                  ...r,
                                  selected: r.onServer ? e.target.checked : r.selected,
                                })),
                            )
                          }
                          slotProps={{
                            input: {
                              "aria-label": `Select all ${KIND_LABEL[kind].toLowerCase()}`,
                            },
                          }}
                        />
                      }
                      label={
                        <Typography variant="subtitle2">
                          {KIND_LABEL[kind]}
                        </Typography>
                      }
                    />
                  ) : (
                    <Typography variant="subtitle2">
                      {KIND_LABEL[kind]}
                    </Typography>
                  )}
                  <Chip
                    size="small"
                    variant="outlined"
                    label={
                      selectable
                        ? `Selected: ${selected} of ${rows.length}`
                        : rows.length
                    }
                  />
                </Stack>
                <Stack
                  divider={<Divider flexItem />}
                  sx={{ border: 1, borderColor: "divider", borderRadius: 1 }}
                >
                  {rows.map((row, index) => {
                    const description = entryDescription(row.entry);
                    return (
                      <Stack
                        key={`${row.name}-${index}`}
                        direction="row"
                        spacing={1}
                        alignItems="center"
                        sx={{ px: selectable ? 1 : 2, py: 1 }}
                      >
                        {selectable && (
                          <Checkbox
                            size="small"
                            checked={row.selected}
                            disabled={disabled}
                            onChange={(e) =>
                              setKind(
                                kind,
                                rows.map((r, i) =>
                                  i === index
                                    ? { ...r, selected: e.target.checked }
                                    : r,
                                ),
                              )
                            }
                            slotProps={{
                              input: {
                                "aria-label": `List ${row.name || "this entry"}`,
                              },
                            }}
                          />
                        )}
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Stack
                            direction="row"
                            spacing={1}
                            alignItems="center"
                            useFlexGap
                            sx={{ flexWrap: "wrap" }}
                          >
                            <Typography
                              variant="body2"
                              sx={{ fontWeight: 500, wordBreak: "break-all" }}
                            >
                              {row.name || "(no name)"}
                            </Typography>
                            {!row.onServer && (
                              <Chip
                                size="small"
                                color="warning"
                                variant="outlined"
                                label="Not on this MCP server"
                              />
                            )}
                          </Stack>
                          {description && (
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              sx={{
                                display: "-webkit-box",
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: "vertical",
                                overflow: "hidden",
                              }}
                            >
                              {description}
                            </Typography>
                          )}
                        </Box>
                      </Stack>
                    );
                  })}
                </Stack>
              </Box>
            );
          })}
        </>
      )}
    </Stack>
  );
}
