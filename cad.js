// Browser entry point. OCC runs locally in a worker; model parameters never need a server.
let worker;
let sequence = 0;
const active = new Map();
const timeoutMs = 90_000;

function reset(error) {
  if (worker) worker.terminate();
  worker = undefined;
  for (const request of active.values()) {
    clearTimeout(request.timer);
    request.reject(error);
  }
  active.clear();
}

function start() {
  const next = new Worker(new URL('./cad-worker.js', import.meta.url), { type: 'module' });
  next.onmessage = ({data}) => {
    const request = active.get(data.id);
    if (!request) return;
    active.delete(data.id);
    clearTimeout(request.timer);
    if (data.error) request.reject(new Error(data.error));
    else request.resolve(data.files);
  };
  next.onerror = () => reset(new Error('CAD 核心加载失败。请刷新页面后重试，或在本地经 HTTP 打开网站。'));
  next.onmessageerror = () => reset(new Error('CAD 核心没有返回可读取的模型。'));
  return next;
}

export async function buildFiles(params, format, part) {
  worker ||= start();
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reset(new Error('模型生成超时。试试缩短螺纹段，或增大螺距。')), timeoutMs);
    active.set(id, {resolve, reject, timer});
    try {
      worker.postMessage({id, params, format, part});
    } catch (error) {
      active.delete(id);
      clearTimeout(timer);
      reject(error);
    }
  });
}
