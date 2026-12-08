export const FORMAT = 'thread-forge-config';
export const SLOT_COUNT = 5;
export const KEY = 'thread-forge.configs.v1';
export function normalizeConfig(input, schema) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('配置必须是对象。');
  const result = {};
  for (const [key, rule] of Object.entries(schema)) {
    const value = input[key]===undefined && rule.defaultValue!==undefined ? rule.defaultValue : input[key];
    if (rule.nullable && (value === null || value === undefined)) {
      result[key] = null;
      continue;
    }
    if (Array.isArray(rule.options)) {
      if (!rule.options.includes(value)) throw Error('不支持的选项：' + key);
    } else if (!(rule.optional && value === null) &&
        (!Number.isFinite(value) || value < rule.min || value > rule.max || (rule.integer && !Number.isInteger(value)))) {
      throw Error('参数缺失或超出范围：' + key);
    }
    result[key] = value;
  }
  return result;
}
export function importConfig(text, schema) {
  if (text.length > 65536) throw Error('JSON 配置超出 64 KiB。');
  const data = JSON.parse(text);
  if (data?.format !== FORMAT || data.version !== 1) throw Error('不是支持的 Thread Forge 配置。');
  return normalizeConfig(data.config, schema);
}
export function exportConfig(config) {
  return JSON.stringify({format:FORMAT,version:1,config}, null, 2) + '\n';
}
export function readStore(storage, schema, verify) {
  const blank = {current:null,slots:Array(SLOT_COUNT).fill(null)};
  const valid = value => {
    try { const out=normalizeConfig(value,schema); verify(out); return out; }
    catch { return null; }
  };
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    if (saved?.version !== 1) return blank;
    return {current:valid(saved.current),slots:blank.slots.map((_,i) => {
      const slot = saved.slots?.[i];
      if (typeof slot?.name !== 'string' || !slot.name.trim()) return null;
      const config = valid(slot.config);
      return config ? {name:slot.name.trim().slice(0,32),config} : null;
    })};
  } catch { return blank; }
}
export function writeStore(storage, state) {
  storage.setItem(KEY, JSON.stringify({version:1,current:state.current,slots:state.slots}));
}
