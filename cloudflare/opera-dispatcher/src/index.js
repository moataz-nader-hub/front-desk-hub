import { DurableObject } from 'cloudflare:workers';
import { createWorker, OperaLaunchGuardCore } from './worker-core.js';

export class OperaLaunchGuard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.guard = new OperaLaunchGuardCore(ctx);
  }

  fetch(request) {
    return this.guard.fetch(request);
  }
}

export default createWorker();
