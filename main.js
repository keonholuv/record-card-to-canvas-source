'use strict';

const obsidian = require('obsidian');
const { Plugin, PluginSettingTab, Setting, Notice, TFile } = obsidian;

const DEFAULT_SETTINGS = {
  typeField: '类型',
  cardWidth: 240,
  cardHeight: 310,
  convertOnModify: true,
  addOnCheck: true,
  triggerField: '加入画布',
  groupMap: {
    '书': ['Books', '书籍'],
    '电影': ['Movies', '电影'],
    '剧集': ['剧集', 'TV'],
    '音乐': ['音乐', 'Music'],
    '旅行': ['旅行', 'Travel'],
    '技术': ['技术', 'Tech'],
    '播客': ['Podcast', '播客']
  }
};

function randomHex() {
  let s = '';
  for (let i = 0; i < 16; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 直接从文件内容解析顶层 frontmatter（不依赖 metadataCache，避免保存瞬间的延迟）
function parseFrontmatter(content) {
  const m = String(content || '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const mm = line.match(/^([\w\u4e00-\u9fa5]+)\s*:\s*(.*)$/);
    if (!mm) continue;
    let val = mm[2].trim();
    if (val === 'true') val = true;
    else if (val === 'false') val = false;
    else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    fm[mm[1]] = val;
  }
  return fm;
}

// 完成日期只取年份数字，如 2026-01-17 / 2026年1月 / 2026年 → 2026
function formatYear(raw) {
  const s = String(raw ?? '').trim();
  const m = s.match(/(\d{4})/);
  return m ? m[1] : s;
}

class RecordCardToCanvas extends Plugin {
  async onload() {
    await this.loadSettings();
    this.processingCanvas = new Set();
    this.processingMd = new Set();
    this.lastWritten = {};

    // 路径一：拖 md 进画布 → 生成的 file 节点自动转文字卡
    if (this.settings.convertOnModify) {
      this.registerEvent(
        this.app.vault.on('modify', (file) => {
          if (file && file.path && file.path.toLowerCase().endsWith('.canvas')) {
            this.processCanvas(file);
          }
        })
      );
    }

    // 路径二：勾选 md 里的触发字段 → 自动生成一张新卡
    if (this.settings.addOnCheck) {
      this.registerEvent(
        this.app.vault.on('modify', (file) => {
          if (file instanceof TFile && file.extension === 'md') {
            this.onNoteModified(file);
          }
        })
      );
    }

    this.addCommand({
      id: 'scan-current-canvas',
      name: '重新扫描当前画布（转换拖入的记录卡片）',
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        const ok = !!f && f.path.toLowerCase().endsWith('.canvas');
        if (!checking && ok) this.processCanvas(f, true);
        return ok;
      }
    });

    this.addCommand({
      id: 'add-active-note-to-canvas',
      name: '立即把当前记录卡片生成一张新卡',
      callback: async () => {
        const f = this.app.workspace.getActiveFile();
        if (f instanceof TFile && f.extension === 'md') await this.addCardFromNote(f);
        else new Notice('请先打开一张记录卡片 md');
      }
    });

    this.addRibbonIcon('layout-grid', '记录卡片 → Canvas（生成新卡）', async () => {
      const f = this.app.workspace.getActiveFile();
      if (f instanceof TFile && f.extension === 'md') await this.addCardFromNote(f);
      else new Notice('请先打开一张记录卡片 md');
    });

    this.addSettingTab(new SettingTab(this.app, this));
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  onunload() {
    // 事件监听由 registerEvent 自动清理，这里仅释放运行中状态
    this.processingCanvas?.clear();
    this.processingMd?.clear();
    this.lastWritten = {};
  }

  findGroup(groups, type) {
    const keys = this.settings.groupMap[type];
    if (!Array.isArray(keys) || !keys.length) return null;
    const lower = keys.map((k) => String(k).toLowerCase());
    return groups.find((g) => {
      const label = String(g.label || '').toLowerCase();
      return lower.some((k) => label.includes(k));
    }) || null;
  }

  extractOneLine(body) {
    const lines = String(body || '').split('\n');
    let inQuote = false;
    for (const line of lines) {
      const callout = line.match(/^>\s*\[!quote\][^\n]*$/);
      if (callout) { inQuote = true; continue; }
      const m = line.match(/^>\s*(?!\[!)(.+)$/);
      if (m && m[1].trim()) return m[1].trim();
      if (inQuote && !line.startsWith('>')) inQuote = false;
    }
    return '';
  }

  buildCardText(fm, mdFile, body) {
    const date = formatYear(fm['完成日期']);
    const cover = String(fm['封面'] ?? '').trim();
    const name = String(fm['名称'] ?? mdFile.basename).trim();
    const oneLine = String(fm['一句话'] ?? '').trim();
    const quote = oneLine || this.extractOneLine(body);

    // 标题：时间 + 空格 + 名称，居中加粗二级标题
    const heading = [date, name || mdFile.basename].filter(Boolean).join(' ');
    const creator = String(fm['创作者'] ?? '').trim();
    const lines = [];
    lines.push('<h2 align="center">' + heading + '</h2>');
    // 创作者：居中、常规字重、字号比标题小；没填就不显示
    if (creator) lines.push('<p align="center">' + creator + '</p>');

    // 封面支持三种：http(s) 在线链接、vault 内相对路径、wiki 嵌入
    let coverLine = '【封面】';
    if (cover) {
      if (/^!\[\[.+\]\]$/.test(cover)) coverLine = cover;
      else if (/^https?:/i.test(cover)) coverLine = '![](' + cover + ')';
      else if (/\.(jpe?g|png|webp|gif)$/i.test(cover)) coverLine = '![](' + cover + ')';
    }
    lines.push(coverLine);
    if (quote) lines.push('> ' + quote);

    return lines.join('\n\n');
  }

  nextPosition(nodes, group) {
    const s = this.settings;
    const padX = 30;
    const padY = 55;
    const gap = 24;
    const cards = nodes.filter((n) => n && n.type === 'text' &&
      n.x >= group.x && n.x < group.x + group.width &&
      n.y >= group.y && n.y < group.y + group.height);
    cards.sort((a, b) => a.y - b.y || a.x - b.x);
    const last = cards[cards.length - 1];
    if (!last) return { x: group.x + padX, y: group.y + padY };
    let x = last.x + s.cardWidth + gap;
    let y = last.y;
    if (x + s.cardWidth > group.x + group.width - padX) {
      x = group.x + padX;
      y = last.y + s.cardHeight + gap;
    }
    return { x, y };
  }

  ensureGroupBounds(group, pos) {
    const s = this.settings;
    const right = pos.x + s.cardWidth + 30;
    const bottom = pos.y + s.cardHeight + 30;
    if (right > group.x + group.width) group.width = right - group.x;
    if (bottom > group.y + group.height) group.height = bottom - group.y;
  }

  // ---------- 路径一：拖拽进来的 file 节点转文字卡 ----------
  async processCanvas(file, force = false) {
    const path = file.path;
    if (this.processingCanvas.has(path)) return;
    this.processingCanvas.add(path);
    try {
      const raw = await this.app.vault.read(file);
      if (!force && raw === this.lastWritten[path]) return;

      let data;
      try { data = JSON.parse(raw); } catch { return; }
      if (!data || !Array.isArray(data.nodes)) return;

      const groups = data.nodes.filter((n) => n && n.type === 'group');
      if (!groups.length) return;

      const fileNodes = data.nodes.filter((n) => n && n.type === 'file' &&
        typeof n.file === 'string' && /\.md$/i.test(n.file));
      if (!fileNodes.length) return;

      const toRemove = new Set();
      const toAdd = [];
      const skipped = [];

      for (const node of fileNodes) {
        const mdFile = this.app.vault.getAbstractFileByPath(node.file);
        if (!(mdFile instanceof TFile)) continue;
        let body = '';
        try { body = await this.app.vault.read(mdFile); } catch { /* ignore */ }
        const fm = parseFrontmatter(body) || this.app.metadataCache.getFileCache(mdFile)?.frontmatter;
        if (!fm) continue;

        const type = String(fm[this.settings.typeField] ?? '').trim();
        if (!type) continue;

        const group = this.findGroup(groups, type);
        if (!group) {
          skipped.push(`「${type}」没有对应分组：${mdFile.basename}`);
          continue;
        }

        const text = this.buildCardText(fm, mdFile, body);
        const pos = this.nextPosition(data.nodes, group);
        this.ensureGroupBounds(group, pos);

        toAdd.push({
          id: randomHex(),
          type: 'text',
          text,
          x: pos.x,
          y: pos.y,
          width: this.settings.cardWidth,
          height: this.settings.cardHeight,
          color: group.color || undefined
        });
        toRemove.add(node.id);
      }

      if (!toAdd.length) {
        if (skipped.length) new Notice(skipped.join('\n'));
        return;
      }

      data.nodes = data.nodes.filter((n) => !toRemove.has(n.id)).concat(toAdd);
      const out = JSON.stringify(data, null, 2);
      this.lastWritten[path] = out;
      await this.app.vault.modify(file, out);

      new Notice(`拖拽转换完成：已加入 ${toAdd.length} 张记录卡片到「${file.basename}」`);
      if (skipped.length) new Notice(skipped.join('\n'));
    } catch (e) {
      console.error('[记录卡片→Canvas]', e);
      new Notice('记录卡片→Canvas 出错：' + e.message);
    } finally {
      this.processingCanvas.delete(path);
    }
  }

  // ---------- 通用：从一张 md 生成一张全新文字卡 ----------
  async findTargetCanvas(type) {
    const canvases = this.app.vault.getFiles().filter((f) => f.extension === 'canvas');
    // 优先当前打开的画布，避免多画布时写错目标
    const active = this.app.workspace.getActiveFile();
    if (active && active.extension === 'canvas') {
      const idx = canvases.findIndex((c) => c.path === active.path);
      if (idx > 0) canvases.unshift(canvases.splice(idx, 1)[0]);
    }
    for (const c of canvases) {
      let d;
      try { d = JSON.parse(await this.app.vault.read(c)); } catch { continue; }
      const groups = (d.nodes || []).filter((n) => n && n.type === 'group');
      if (this.findGroup(groups, type)) return c;
    }
    return null;
  }

  async addCardFromNote(mdFile) {
    let body = '';
    try { body = await this.app.vault.read(mdFile); } catch { return false; }
    const fm = parseFrontmatter(body) || this.app.metadataCache.getFileCache(mdFile)?.frontmatter;
    if (!fm) { new Notice('这张笔记没有 frontmatter'); return false; }

    const type = String(fm[this.settings.typeField] ?? '').trim();
    if (!type) {
      new Notice('这张笔记没有「' + this.settings.typeField + '」字段，不是记录卡片');
      return false;
    }

    const target = await this.findTargetCanvas(type);
    if (!target) { new Notice('没有找到带「' + type + '」分组框的画布'); return false; }

    let data;
    try { data = JSON.parse(await this.app.vault.read(target)); } catch { new Notice('画布 JSON 解析失败'); return false; }
    const groups = (data.nodes || []).filter((n) => n && n.type === 'group');
    const group = this.findGroup(groups, type);
    if (!group) { new Notice('「' + type + '」没有对应分组框'); return false; }

    const text = this.buildCardText(fm, mdFile, body);
    const pos = this.nextPosition(data.nodes, group);
    this.ensureGroupBounds(group, pos);
    data.nodes.push({
      id: randomHex(),
      type: 'text',
      text,
      x: pos.x,
      y: pos.y,
      width: this.settings.cardWidth,
      height: this.settings.cardHeight,
      color: group.color || undefined
    });

    const out = JSON.stringify(data, null, 2);
    this.lastWritten[target.path] = out;
    await this.app.vault.modify(target, out);
    new Notice('已生成新卡：' + String(fm['名称'] ?? mdFile.basename) + ' → ' + target.basename);
    return true;
  }

  // ---------- 路径二：勾选字段触发 ----------
  async onNoteModified(file) {
    if (this.processingMd.has(file.path)) return;
    const field = this.settings.triggerField;
    let body;
    try { body = await this.app.vault.read(file); } catch { return; }
    const fm = parseFrontmatter(body);
    if (!fm || fm[field] !== true) return;

    this.processingMd.add(file.path);
    try {
      const ok = await this.addCardFromNote(file);
      if (ok) {
        await this.resetTriggerField(file, field);
        new Notice('开关「' + field + '」已自动复位；改完内容再勾选即可生成下一张卡');
      }
    } finally {
      this.processingMd.delete(file.path);
    }
  }

  async resetTriggerField(file, field) {
    try {
      const content = await this.app.vault.read(file);
      const re = new RegExp('(^' + escapeRegExp(field) + '\\s*:\\s*)true[ \\t]*$', 'mi');
      if (!re.test(content)) return;
      await this.app.vault.modify(file, content.replace(re, '$1false'));
    } catch (e) {
      console.error('[记录卡片→Canvas] 复位触发字段失败', e);
    }
  }
}

class SettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: '记录卡片 → Canvas 设置' });

    new Setting(containerEl)
      .setName('勾选字段自动生成')
      .setDesc('在 md 里把触发字段勾成 true 并保存，就自动生成一张新卡，随后开关自动复位。改完插件设置需重启 Obsidian。')
      .addToggle((t) => t.setValue(this.plugin.settings.addOnCheck)
        .onChange(async (v) => {
          this.plugin.settings.addOnCheck = v;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('触发字段名')
      .setDesc('frontmatter 里用作"生成开关"的布尔字段。想用「公开」触发就改成 公开。')
      .addText((t) => t.setValue(this.plugin.settings.triggerField)
        .onChange(async (v) => {
          const s = v.trim();
          if (s) { this.plugin.settings.triggerField = s; await this.plugin.saveSettings(); }
        }));

    new Setting(containerEl)
      .setName('拖拽自动转换')
      .setDesc('把 md 拖进画布后，file 节点自动转成文字卡')
      .addToggle((t) => t.setValue(this.plugin.settings.convertOnModify)
        .onChange(async (v) => {
          this.plugin.settings.convertOnModify = v;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('类型字段名')
      .setDesc('frontmatter 里用来判断书/电影的字段名')
      .addText((t) => t.setValue(this.plugin.settings.typeField)
        .onChange(async (v) => {
          this.plugin.settings.typeField = v;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('卡片宽度')
      .addText((t) => t.setValue(String(this.plugin.settings.cardWidth))
        .onChange(async (v) => {
          const n = parseInt(v, 10);
          if (n > 0) { this.plugin.settings.cardWidth = n; await this.plugin.saveSettings(); }
        }));

    new Setting(containerEl)
      .setName('卡片高度')
      .addText((t) => t.setValue(String(this.plugin.settings.cardHeight))
        .onChange(async (v) => {
          const n = parseInt(v, 10);
          if (n > 0) { this.plugin.settings.cardHeight = n; await this.plugin.saveSettings(); }
        }));

    new Setting(containerEl)
      .setName('分组匹配规则')
      .setDesc('JSON：类型 → 分组标题包含的关键词（不区分大小写）')
      .addTextArea((t) => {
        t.setValue(JSON.stringify(this.plugin.settings.groupMap, null, 2));
        t.inputEl.rows = 8;
        t.inputEl.style.width = '100%';
        t.onChange(async (v) => {
          try {
            const obj = JSON.parse(v);
            this.plugin.settings.groupMap = obj;
            await this.plugin.saveSettings();
          } catch { /* 等用户写完合法 JSON */ }
        });
      });
  }
}

module.exports = RecordCardToCanvas;
