import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { robotCheckMessage, useRobotCheck, type RobotCheck } from "./robot-check";
import { RobotCheckProvider } from "./robot-check-on";

/** The hook as a form gets it. */
function inForm(on: boolean): { robot: RobotCheck; html: string } {
  let robot: RobotCheck | null = null;
  function Form() {
    robot = useRobotCheck();
    return <form>{robot.box}</form>;
  }
  const html = renderToStaticMarkup(
    <RobotCheckProvider on={on}>
      <Form />
    </RobotCheckProvider>,
  );
  return { robot: robot!, html };
}

describe("the robot check in a form", () => {
  it("without a check there is no token to wait for, and nothing is drawn", async () => {
    const { robot, html } = inForm(false);
    expect(html).toBe("<form></form>");
    await expect(robot.token()).resolves.toBeUndefined();
  });

  it("with one, nothing is loaded or drawn until a code is asked for", () => {
    expect(inForm(true).html).toBe("<form></form>");
  });
});

describe("messages from the page with the check", () => {
  const frame = {} as Window;
  const origin = "https://cellr.test";
  const event = (over: object = {}) => ({
    origin,
    source: frame,
    data: { cellrRobotCheck: { type: "token", token: "t" } },
    ...over,
  });

  it("the frame's own", () => {
    expect(robotCheckMessage(event(), frame, origin)).toEqual({ type: "token", token: "t" });
  });

  it.each([
    ["another site", { origin: "https://evil.test" }],
    ["another window", { source: {} as Window }],
    ["something else", { data: "hello" }],
    ["nothing", { data: null }],
    ["a token that cannot be one", { data: { cellrRobotCheck: { type: "token", token: 5 } } }],
  ])("%s is not listened to", (_who, over) => {
    expect(robotCheckMessage(event(over), frame, origin)).toBeNull();
    expect(robotCheckMessage(event(), undefined, origin)).toBeNull();
  });
});
