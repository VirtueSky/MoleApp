import { expect, test } from "vitest";
import { parseAppearance } from "./appearance";

test("saved appearance falls back to the defaults", () => {
  const defaults = { theme: "system", glass: "normal" };
  for (const saved of [null, "{broken", "null", "3", '{"theme":"pink","glass":1}']) expect(parseAppearance(saved)).toEqual(defaults);
  expect(parseAppearance('{"theme":"dark"}')).toEqual({ theme: "dark", glass: "normal" });
  expect(parseAppearance('{"theme":"light","glass":"solid"}')).toEqual({ theme: "light", glass: "solid" });
});
