// Each case reproduces a kind of mistake a real model made. The sentences are written for the tests.
import { describe, expect, it } from "vitest";
import { readWithRules } from "../src/reading/keywords";
import { extraction, reference, request, run, vendor } from "./helpers";

const read = (text: string, over: Parameters<typeof extraction>[0], options: Parameters<typeof run>[1] = {}) => {
  const r = request(text);
  const out = run([r], { ...options, model: { [r.id]: extraction(over) } });
  return { row: out.row(r), codes: (out.row(r).workItemId ? out.item(r).facts.flags : []).map((f) => f.code), out, r };
};
const hazard = (type: string, evidence: string) => ({ hazards: [{ type: type as never, evidence }] });
const common = { component: "common_area" as const, category: "unknown" as const };

describe("hazards must be supported by the message", () => {
  it("does not accept 'near electrical' when nothing electrical is mentioned", () => {
    const text = "The irrigation is flooding the path every morning right now";
    const out = read(text, {
      component: "landscaping",
      category: "landscaping",
      ...hazard("flooding_near_electrical", "flooding the path"),
    });
    expect(out.row.urgencyReason).not.toMatch(/electrical/);
    expect(out.codes).toContain("hazard_corrected");
    expect(out.row.needsHumanReview).toBe(true);
  });
  it("does not call it an emergency once the trapped person is out", () => {
    const text =
      "The lift stopped with a resident inside; the firefighters came and got him out. It is switched off now.";
    const out = read(text, {
      component: "elevator",
      category: "elevator",
      ...hazard("person_trapped", "a resident inside"),
    });
    expect(out.row.urgency).toBe("high");
    expect(out.codes).toContain("past_emergency");
  });
  it("keeps an emergency while someone is still trapped", () => {
    const text = "Someone is still trapped in the elevator";
    const out = read(text, {
      component: "elevator",
      category: "elevator",
      ...hazard("person_trapped", "still trapped"),
    });
    expect(out.row.urgency).toBe("emergency");
  });
  it("asks a person about a leak that happens only when it rains", () => {
    const text = "The roof leaks into my closet whenever it rains.";
    const out = read(text, {
      component: "roof",
      category: "roofing",
      location: "inside_unit",
      ...hazard("active_water_leak", "roof leaks"),
    });
    expect(out.row).toMatchObject({ urgency: "normal", needsHumanReview: true });
    expect(out.row.approvalPath).not.toBe("emergency_dispatch");
    expect(out.codes).toContain("intermittent_leak");
  });
  it("does not title an occasional leak as active", () => {
    const text = "The roof leaks into my closet whenever it rains.";
    const out = read(text, {
      component: "roof",
      category: "roofing",
      summary_en: "There is an active leak from the roof into a closet.",
      ...hazard("active_water_leak", "roof leaks"),
    });
    expect(out.out.item(out.r).facts.title).toBe(
      "There is a leak from the roof into a closet (reported as happening only at times).",
    );
  });
  it("adds exposed wiring the model missed, as high urgency", () => {
    const out = read("The control cabinet is open and there are wires exposed.", {
      component: "landscaping",
      category: "landscaping",
    });
    expect(out.row.urgency).toBe("high");
    expect(out.codes).toContain("model_missed_hazard");
  });
});

describe("real problems are not lost or downplayed", () => {
  it("queues a pest problem the model called 'other'", () => {
    const out = read("There are mice in the shared trash room.", {
      request_type: "other",
      ...common,
      category: "pest_control",
    });
    expect(out.row).toMatchObject({
      requestType: "maintenance",
      responsibility: "association",
      category: "pest_control",
    });
    expect(out.codes).toContain("type_from_keywords");
  });
  it("never drops an 'other' message without a person seeing it", () => {
    const out = read("When is the next social evening?", {
      request_type: "other",
      component: "unknown",
      category: "unknown",
    });
    expect(out.row.workItemId).not.toBeNull();
    expect(out.row.needsHumanReview).toBe(true);
  });
  it("does not rank a reported defect low just because the model called it information", () => {
    const out = read("There is a deep hole in the parking lot.", {
      component: "parking",
      category: "paving",
      informational_only: true,
    });
    expect(out.row.urgency).toBe("normal");
  });
});

describe("cosmetic claims", () => {
  it("are not accepted for something broken", () => {
    const out = read("The spa water has turned murky and smells odd.", {
      component: "pool",
      category: "pool",
      cosmetic_only: true,
    });
    expect(out.row.urgency).toBe("normal");
  });
  it("are accepted when the wording is about appearance", () => {
    const out = read("The paint is peeling on the outside wall.", {
      component: "exterior_wall",
      category: "painting",
      cosmetic_only: true,
    });
    expect(out.row.urgency).toBe("low");
  });
});

describe("responsibility", () => {
  it("is the association's when the message places the problem in a shared area", () => {
    const out = read("Water is coming out of a wall in the shared hallway", {
      component: "unknown",
      category: "plumbing",
      location: "common_area",
    });
    expect(out.row.responsibility).toBe("association");
  });
  it("covers shared things that are not on the brief's list", () => {
    const out = read("The stair handrail by the clubhouse is loose.", {
      ...common,
      category: "handyman",
      location: "common_area",
    });
    expect(out.row.responsibility).toBe("association");
  });
  it("leaves a light on one unit's porch for a person", () => {
    const out = read("Can you change the bulb in my porch light on my unit?", {
      component: "interior_fixture",
      category: "electrical",
      location: "inside_unit",
    });
    expect(out.row.responsibility).toBe("unclear");
  });
  it("never lets water-damage clean-up stand in for plumbing", () => {
    const restoration = vendor({ id: "res", name: "Restore Co", trades: ["restoration"] });
    const out = read(
      "A shared pipe is leaking",
      { component: "shared_pipe", category: "plumbing" },
      { reference: reference({ vendors: [restoration] }) },
    );
    expect(out.row.vendor).toBe("no eligible vendor");
  });
});

describe("carbon monoxide", () => {
  const hazards = (text: string) => readWithRules(text).hazards.map((h) => h.type);

  it.each([
    "The carbon monoxide alarm in the garage keeps sounding",
    "Our CO detector went off twice tonight",
    "I think there is a carbon monoxide leak in the boiler room",
    "La alarma de monoxido de carbono esta sonando en el pasillo",
  ])("is a life danger: %s", (text) => {
    expect(hazards(text)).toContain("other_life_danger");
  });
  it("treats a faulty detector as a safety fault, not an emergency", () => {
    const read = readWithRules("The carbon monoxide detector in the hallway is broken");
    expect(read.hazards.map((h) => h.type)).toEqual(["life_safety_system_fault"]);
    expect(read.category).toBe("fire_safety");
  });
  it.each([
    "When will carbon monoxide detectors be installed?",
    "The CO alarm is not sounding during tests, is that normal?",
    "CO-02 sent me a notice about the alarm",
  ])("does not raise an emergency for: %s", (text) => {
    expect(hazards(text)).not.toContain("other_life_danger");
  });
  it("keeps the emergency when the model misses it and calls the message 'other'", () => {
    const out = read("The carbon monoxide alarm keeps sounding and someone feels dizzy.", {
      request_type: "other",
      location: "unclear",
    });
    expect(out.row).toMatchObject({ requestType: "maintenance", urgency: "emergency", needsHumanReview: true });
  });
});

describe("phone notes typed by the front desk", () => {
  it("are not treated as coming from the same person", () => {
    const desk = { senderName: "Front desk (call)", senderEmail: null, address: null };
    const a = request("Caller says the gate is not closing", desk);
    const b = request("Caller says the gate keypad is broken at the back", { ...desk, address: "9 Willow Lane" });
    const out = run([a, b]);
    expect(out.row(b).linkReason).not.toMatch(/same sender/);
  });
});
