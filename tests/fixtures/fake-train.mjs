// Fake trainer: N steps, each sleeps and writes a checkpoint. Resumes from the checkpoint directory.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.env.EVIDRA_TRAIN_CHECKPOINT_DIR;
const steps = Number(process.argv[2] ?? 6);
const stepMs = Number(process.argv[3] ?? 300);
const mode = process.argv[4] ?? "ok";
mkdirSync(dir, { recursive: true });
const stepFile = join(dir, "step.txt");
let step = existsSync(stepFile) ? Number(readFileSync(stepFile, "utf8")) : 0;
console.log(`start resume=${process.env.EVIDRA_TRAIN_RESUME} from step ${step}`);
appendFileSync(join(dir, "starts.log"), `${process.env.EVIDRA_TRAIN_RESUME} ${step}\n`);
if (mode === "fail") { console.error("Traceback: ValueError: bad shape"); process.exit(3); }
if (mode === "oom") { console.error("torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 2 GiB"); process.exit(1); }
if (mode === "hang") { setTimeout(() => {}, 600_000); }
else {
  while (step < steps) {
    await new Promise((r) => setTimeout(r, stepMs));
    step += 1;
    writeFileSync(stepFile, String(step));
    writeFileSync(process.env.EVIDRA_TRAIN_PROGRESS, JSON.stringify({ fraction: step / steps, step: `${step}/${steps}` }));
    console.log(`step ${step}`);
  }
  if (mode !== "nooutput") writeFileSync(join(dir, "final.pt"), `weights-after-${step}`);
}
