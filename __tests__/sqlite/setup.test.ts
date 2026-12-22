import { expect, it, onTestFinished } from "vitest";

import { createTestWorld } from "@handijitcom/engine-bookkeeping-and-finance/testing";
import type { TestWorld } from "@handijitcom/engine-bookkeeping-and-finance/testing";

type Category = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
};

const open = (names: readonly string[], runs: string[] = []): TestWorld => {
  const world = createTestWorld({
    sector: {
      setup: (call) => {
        for (const name of names) {
          const { row } = call<{ row: Category }>("treasury.category:save", {
            name,
            kind: "expense",
          });
          runs.push(row.name);
        }
      },
    },
  });
  onTestFinished(world.close);
  return world;
};
const categories = (world: TestWorld): readonly Category[] =>
  world.answer<{ rows: Category[] }>("treasury.category:list", { limit: 100 })
    .rows;
const names = (world: TestWorld): readonly string[] =>
  categories(world).map(({ name }) => name);

it("a new file has the program's lists before its first screen, and is still a new file", () => {
  const runs: string[] = [];
  const world = open(["Kira", "Yakıt"], runs);
  expect(names(world)).toEqual(["Kira", "Yakıt"]);
  expect(world.call("shell.firstRun")).toMatchObject({ due: true });
  // Nobody did it, so nothing of it is offered to be taken back.
  expect(world.answer("core.undo.peek")).toMatchObject({ value: null });
  world.restart();
  expect(runs).toEqual(["Kira", "Yakıt"]);
});

it("an operation answers the program's lists with what it wrote", () => {
  const written: unknown[] = [];
  const world = createTestWorld({
    sector: {
      setup: (call) =>
        written.push(
          call("reminders.task.add", { title: "Kira", dueDate: "2026-12-22" })
        ),
    },
  });
  onTestFinished(world.close);
  expect(written).toEqual([expect.objectContaining({ title: "Kira" })]);
});

it("what the user renamed or deleted stays so at the next start and after a restore", async () => {
  const world = open(["Kira", "Yakıt"]);
  const [rent, fuel] = categories(world) as [Category, Category];
  world.answer("treasury.category:save", {
    id: rent.id,
    version: rent.version,
    name: "Depo kirası",
    kind: "expense",
  });
  world.answer("treasury.category:remove", {
    id: fuel.id,
    version: fuel.version,
  });
  world.restart();
  expect(names(world)).toEqual(["Depo kirası"]);
  const taken = await world.backups.create("manual");
  world.answer("treasury.category:save", { name: "Sonraki", kind: "expense" });
  await world.backups.restore(taken.path);
  world.restart();
  expect(names(world)).toEqual(["Depo kirası"]);
});

it("a list the engine refuses stops the start and names the operation", () => {
  expect(() => open(["Kira", ""])).toThrow(/treasury\.category:save/u);
});
