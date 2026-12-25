import { after, before, test, TestContext } from "node:test";
import assert from "node:assert/strict";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import path from "node:path";
import express, { Request, Response } from "express";
import router from "./render";
import { getSingleParam } from "../route-params";
import { renderQueue } from "../render-queue";
import { OUTPUTS_DIR } from "../config";

let server: Server;
let base: string;

before(async () => {
  const app = express();
  app.use("/api", router);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/render`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const get = async (url: string) => {
  const res = await fetch(`${base}/${url}`);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

const newJob = () => renderQueue.createJob({ audioPath: "", scenes: [], metadata: {} });

const completedJob = (outputPath: string) => {
  const id = newJob();
  renderQueue.markJobAsCompleted(id, outputPath);
  return id;
};

test("C4: getSingleParam returns a single non-empty string only", () => {
  assert.equal(getSingleParam("abc"), "abc");
  for (const value of [["a"], ["a", "b"], [], "", undefined, null, 5, {}]) {
    assert.equal(getSingleParam(value), null, JSON.stringify(value));
  }
});

type Handler = (req: Request, res: Response) => unknown;

const handlerFor = (routePath: string): Handler => {
  const { stack } = router as unknown as {
    stack: Array<{ route?: { path: string; stack: Array<{ handle: Handler }> } }>;
  };
  const layer = stack.find((l) => l.route?.path === routePath);
  assert.ok(layer?.route, `route ${routePath} not found`);
  return layer.route.stack[0].handle;
};

for (const route of ["/render/:id/status", "/render/:id/download"]) {
  test(`C5: ${route} rejects an array id with 400 before any lookup`, (t: TestContext) => {
    const lookup = t.mock.method(renderQueue, "getJob");
    const sent: { status: number; body?: unknown } = { status: 200 };
    const res = {
      status(code: number) {
        sent.status = code;
        return res;
      },
      json(body: unknown) {
        sent.body = body;
        return res;
      },
    };
    handlerFor(route)(
      { params: { id: [newJob()] } } as unknown as Request,
      res as unknown as Response
    );
    assert.deepEqual(sent, { status: 400, body: { error: "Invalid render job id" } });
    assert.equal(lookup.mock.callCount(), 0);
  });
}

test("C6: unknown and non-UUID ids give 404 on both routes", async () => {
  for (const id of ["00000000-0000-4000-8000-000000000000", "not-a-uuid"]) {
    for (const action of ["status", "download"]) {
      const res = await get(`${id}/${action}`);
      assert.equal(res.status, 404);
      assert.deepEqual(res.body, { error: "Job not found" });
    }
  }
});

test("C6: a pending job has a status and cannot be downloaded", async () => {
  const id = newJob();
  const status = await get(`${id}/status`);
  assert.equal(status.status, 200);
  assert.equal(status.body.jobId, id);
  assert.equal(status.body.status, "pending");
  assert.equal(status.body.progress, 0);

  const download = await get(`${id}/download`);
  assert.equal(download.status, 400);
  assert.equal(download.body.error, "Video not ready for download");
});

for (const [name, outputPath] of [
  ["a sibling folder sharing the prefix", `${OUTPUTS_DIR}-other/x.mov`],
  ["a parent traversal", `${OUTPUTS_DIR}/../x.mov`],
  ["an unrelated file", path.resolve(OUTPUTS_DIR, "..", "config.ts")],
]) {
  test(`C7: output path in ${name} gives 403`, async () => {
    const res = await get(`${completedJob(outputPath)}/download`);
    assert.equal(res.status, 403);
    assert.deepEqual(res.body, { error: "Access denied" });
  });
}

test("C7: a missing file inside the outputs folder gives 404", async () => {
  const id = completedJob(path.join(OUTPUTS_DIR, "does-not-exist-for-test.mov"));
  const res = await get(`${id}/download`);
  assert.equal(res.status, 404);
  assert.deepEqual(res.body, { error: "Video file not found" });
});
