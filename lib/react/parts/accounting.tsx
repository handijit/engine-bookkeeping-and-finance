import { sayError } from "@handijitcom/app-kit/program-react";
import { RulesPanel } from "@handijitcom/app-kit/react";
import type { CodeSource } from "@handijitcom/engine-bookkeeping-and-finance";
import { Field, FormGrid, FormGridItem, Input, toast } from "@handijitcom/ui";
import { useState } from "react";
import type { ReactElement } from "react";

import { useBooks } from "../kit";

// The accountant's codes: on their own tab, and asked for by a month that lacks them.

/** A source of the export with its accounting code (`accountingExport.codes`). */
type CodeLine = CodeSource & {
  readonly group: string;
  readonly label: string;
  readonly value: string | null;
  readonly suggestion: string | null;
  readonly isOptional: boolean;
};
/** What was typed, by the source's key. */
type TypedCodes = Readonly<Record<string, string>>;

const codeKey = ({ code, side, type }: CodeSource): string =>
  `${type}|${code}|${side}`;

/** The lines under their headings, in the order they came. */
const groupsOf = (
  lines: readonly CodeLine[]
): readonly (readonly [string, readonly CodeLine[]])[] => {
  const groups = new Map<string, CodeLine[]>();
  for (const line of lines) {
    const group = groups.get(line.group);
    if (group === undefined) groups.set(line.group, [line]);
    else group.push(line);
  }
  return [...groups];
};

/** What `accountingExport.codes.save` takes of the lines, as typed. */
const codeItems = (
  lines: readonly CodeLine[],
  valueOf: (line: CodeLine) => string
): readonly (CodeSource & { readonly value: string })[] =>
  lines.map((line) => ({
    type: line.type,
    code: line.code,
    side: line.side,
    value: valueOf(line),
  }));

type CodeFieldsProps = {
  readonly lines: readonly CodeLine[];
  readonly valueOf: (line: CodeLine) => string;
  readonly onChange: (key: string, value: string) => void;
};

/** One cell per code of `FormGrid`; the uniform chart's own code is told under an empty one. */
const CodeCells = ({
  lines,
  onChange,
  valueOf,
}: CodeFieldsProps): ReactElement => (
  <>
    {lines.map((line) => {
      const value = valueOf(line);
      return (
        <FormGridItem key={codeKey(line)} span={4}>
          <Field
            label={line.label}
            {...(value === "" && line.suggestion !== null
              ? { hint: `Tekdüzen hesap planında ${line.suggestion}` }
              : {})}
          >
            {(field) => (
              <Input
                {...field}
                maxLength={40}
                value={value}
                onChange={(event) =>
                  onChange(codeKey(line), event.target.value)
                }
              />
            )}
          </Field>
        </FormGridItem>
      );
    })}
  </>
);

type AccountCodesProps = {
  readonly lines: readonly CodeLine[];
  readonly onSaved: () => void;
};

/** Dönem kapanışı > Hesap kodları: a card for each kind of source, saved on its own. */
const AccountCodes = ({ lines, onSaved }: AccountCodesProps): ReactElement => {
  const { call } = useBooks();
  const [typed, setTyped] = useState<TypedCodes>({});
  const [saving, setSaving] = useState<string | null>(null);
  const valueOf = (line: CodeLine): string =>
    typed[codeKey(line)] ?? line.value ?? "";
  const isChanged = (line: CodeLine): boolean =>
    valueOf(line).trim() !== (line.value ?? "");
  const save = async (
    group: string,
    own: readonly CodeLine[]
  ): Promise<void> => {
    setSaving(group);
    try {
      await call("accountingExport.codes.save", {
        items: codeItems(own.filter(isChanged), valueOf),
      });
      toast.success("Hesap kodları kaydedildi.");
      onSaved();
    } catch (error) {
      toast.error(sayError(error));
    } finally {
      setSaving(null);
    }
  };
  return (
    <RulesPanel
      testId="account-codes"
      sections={groupsOf(lines).map(([group, own]) => ({
        id: own[0]?.type as string,
        label: group,
        ...(own[0]?.type === "product_group"
          ? {
              description:
                "Boş bırakırsanız grubun satışı ve alışı belgenin kendi koduna yazılır.",
            }
          : {}),
        content: (
          <FormGrid>
            <CodeCells
              lines={own}
              valueOf={valueOf}
              onChange={(key, value) =>
                setTyped((all) => ({ ...all, [key]: value }))
              }
            />
          </FormGrid>
        ),
        isDirty: own.some(isChanged),
        isSaving: saving === group,
        onSave: () => save(group, own),
      }))}
    />
  );
};

export type { CodeLine, TypedCodes };
export { AccountCodes, CodeCells, codeItems, codeKey, groupsOf };
