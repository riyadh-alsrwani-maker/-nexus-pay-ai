"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { registry } = require("../agents/registry");
const { buildAgentCollaborationGraph } = require("../services/agentCollaboration");

test("collaboration graph is bounded by the registry and exposes explicit directional links", () => {
    const { nodes, edges } = buildAgentCollaborationGraph();
    const registryIds = registry.map(agent => agent.id);
    const ids = new Set(nodes.map(node => node.id));
    assert.deepEqual([...ids], registryIds);
    assert.equal(ids.size, nodes.length);
    const pairs = new Set();
    for (const { from, to, kind } of edges) {
        assert.ok(ids.has(from) && ids.has(to));
        assert.notEqual(from, to);
        assert.ok(["planning", "evidence", "feasibility", "review"].includes(kind));
        pairs.add(from + ":" + to);
    }
    assert.equal(pairs.size, edges.length);
    assert.deepEqual(edges.find(edge => edge.from === "MARKET_INTELLIGENCE" && edge.to === "OPPORTUNITY_SCOUT"),
        { from: "MARKET_INTELLIGENCE", to: "OPPORTUNITY_SCOUT", kind: "evidence" });
    assert.ok(!pairs.has("OPPORTUNITY_SCOUT:MARKET_INTELLIGENCE"));
});

test("each collaboration graph response has independent data", () => {
    const first = buildAgentCollaborationGraph();
    const expected = buildAgentCollaborationGraph();
    first.nodes[0].description = "changed";
    first.edges[0].kind = "changed";
    first.nodes.pop();
    first.edges.pop();
    assert.deepEqual(buildAgentCollaborationGraph(), expected);
});
