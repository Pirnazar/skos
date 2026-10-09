import { describe, expect, it } from "vitest";
import {
  MoneyError,
  add,
  discountPercent,
  formatMoney,
  fromMajorInteger,
  money,
  multiply,
  parseMajor,
  sum,
  toDecimalString,
} from "./money";

describe("money", () => {
  it("хранит только целые минорные единицы", () => {
    expect(() => money(10.5, "TMT")).toThrow(MoneyError);
    expect(money(1050, "TMT")).toEqual({ amount: 1050, currency: "TMT" });
  });

  it("складывает и умножает без ошибок float", () => {
    // 0.1 + 0.2 в float = 0.30000000000000004; в минорных единицах — ровно 30
    expect(add(money(10, "RUB"), money(20, "RUB")).amount).toBe(30);
    expect(multiply(money(35_000, "TMT"), 3)).toEqual(money(105_000, "TMT"));
    expect(sum([money(19_990, "RUB"), money(10, "RUB"), money(1, "RUB")], "RUB").amount).toBe(20_001);
  });

  it("не складывает разные валюты", () => {
    expect(() => add(money(100, "TMT"), money(100, "RUB"))).toThrow(MoneyError);
  });

  it("не умножает на дробное или отрицательное количество", () => {
    expect(() => multiply(money(100, "TMT"), 1.5)).toThrow(MoneyError);
    expect(() => multiply(money(100, "TMT"), -1)).toThrow(MoneyError);
  });

  it("разбирает строку без float-арифметики", () => {
    expect(parseMajor("350", "TMT")).toEqual(money(35_000, "TMT"));
    expect(parseMajor("1 290,9", "RUB")).toEqual(money(129_090, "RUB"));
    expect(parseMajor("1.005", "RUB")).toBeNull();
    expect(parseMajor("abc", "RUB")).toBeNull();
    expect(fromMajorInteger(480, "TMT").amount).toBe(48_000);
  });

  it("форматирует цену по шаблону валюты", () => {
    expect(formatMoney(money(35_000, "TMT"))).toBe("350 TMT");
    expect(formatMoney(money(249_000, "TMT"))).toBe("2 490 TMT");
    expect(formatMoney(money(499_050, "RUB"))).toBe("4 990,50 ₽");
    expect(toDecimalString(money(35_005, "TMT"))).toBe("350.05");
  });

  it("считает скидку только при реально более высокой старой цене", () => {
    expect(discountPercent(money(62_000, "TMT"), money(72_000, "TMT"))).toBe(13);
    expect(discountPercent(money(62_000, "TMT"), money(62_000, "TMT"))).toBeNull();
    expect(discountPercent(money(62_000, "TMT"), null)).toBeNull();
    expect(discountPercent(money(62_000, "TMT"), money(72_000, "RUB"))).toBeNull();
  });
});
