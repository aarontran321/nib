# Overnight engineering brief

Work only in this private repo. Read README and the latest STATUS.md first. One coordinator owns integration, git and status. If mkdir .night-lock fails, check for an active prior run and stop if active or uncertain. Release your own lock on completion. Never edit over unrelated changes. Delegate independent tests or frontend to at most two workers with disjoint files when helpful, no nested delegation. Keep handoffs short. Use .venv. No paid APIs, deployments, messages or publishing. Bind services to loopback only.

Build the smallest complete experiment before extras. Preserve a runnable baseline. Each pass should run the tests, exercise the result, identify the most important flaw and fix it, then rerun. Up to two focused refinement cycles per pass. Stop on quota errors. Record evidence, reproduction commands, limitations and next priority in STATUS.md. Commit coherent tested milestones as they land, including relevant docs. Review staged diffs, exclude secrets, captures, dependencies and generated clutter. Before each push verify gh repo view --json nameWithOwner,visibility shows aarontran321/trace-arm PRIVATE. Push main normally, never force. No empty or cosmetic activity commits.

## Demo direction

A tabletop instrument with an articulated arm occupying most of the frame. Distinct shoulder and elbow, convincing shadows, warm porcelain links, graphite joints, vivid orange block. Thin dotted requested path, solid measured ink trail. Immediate replayable example, draw or drag directly, undo/reset, keyboard controls. Avoid dashboard chrome. Show the elbow hitting a constraint even when the pen has clearance. If an obstacle covers the requested stroke, explicitly mark skipped ink. No teleporting joints, fake telemetry or silent clipping. Stop safely when no route is found. Prefer a reliable top-down view over perspective that breaks drawing. Use real MuJoCo samples for playback. Distinguish planning from execution time.

## Morning handoff

Keep a local silent 1080p MP4 in captures/ if feasible, using a deterministic replay of actual simulation data. No upload. Write MORNING.md with launch steps, demo path, current limitations, test results and three short numbered X posts, each under 280 characters. Replace planned claims with observed behavior. Include one failure case. No claims of AI learning.
