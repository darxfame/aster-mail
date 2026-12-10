const tr = require('../src/i18n.js').text;

const classes = {
  connection: ['Состояние подключения', 'get_account'],
  mailRead: ['Чтение почты и контактов', 'list_folders search_mail read_mail read_draft search_contacts get_identity contact_history contact_photo read_attachment get_content_images'],
  mailWrite: ['Запись в почту и контакты', 'create_folder move_mail create_draft update_draft mail_action folder_action create_contact upload_attachment select_attachments release_attachment'],
  send: ['Отправка писем', 'send_mail send_draft message_meeting'],
  calendarRead: ['Чтение календаря', 'list_meetings search_meetings read_meeting get_availability find_meeting_slots meeting_conflicts'],
  calendarWrite: ['Изменения календаря', 'create_meeting update_meeting respond_meeting remove_meeting join_meeting set_meeting_reminders'],
  rules: ['Почтовые правила и автоответы', 'create_rule list_rules update_rule delete_rule get_auto_replies set_auto_replies'],
  client: ['Управление приложением и модулями', 'attachment_action get_quick_replies set_quick_replies get_mail_reminders set_mail_reminder remove_mail_reminder get_waiting_replies wait_for_reply remove_waiting_reply get_signature set_signature get_colleagues set_colleagues get_client_settings client_action open_client_panel list_modules manage_module run_module_command'],
};
const labels = Object.freeze(Object.fromEntries(Object.entries(classes).map(([key, [label]]) => [key, label])));
const tools = new Map(Object.entries(classes).flatMap(([key, [, names]]) => names.split(' ').map(name => [name, key])));
const modes = Object.freeze({ deny: 'Запрещено', confirm: 'С подтверждением', allow: 'Разрешено' });
const defaults = Object.freeze(Object.fromEntries(Object.keys(classes).map(key => [key, ['connection', 'mailRead', 'calendarRead'].includes(key) ? 'allow' : 'deny'])));

function normalize(value) {
  return Object.freeze(Object.fromEntries(Object.keys(classes).map(key => {
    const mode = value?.[key];
    return [key, typeof mode === 'string' && Object.hasOwn(modes, mode) ? mode : defaults[key]];
  })));
}

function toolClasses(name, input) {
  const primary = tools.get(name);
  if (!primary) return [];
  if (name === 'read_attachment' || name === 'get_content_images') return [input?.sourceKind === 'meeting' ? 'calendarRead' : primary];
  if (name === 'attachment_action' && input?.sourceId && input.action !== 'close_preview') return [primary, input.sourceKind === 'meeting' ? 'calendarRead' : 'mailRead'];
  if (name === 'message_meeting') return [primary, 'calendarRead'];
  if ((['send_mail', 'create_draft'].includes(name) && input?.reference) || name === 'send_draft') return [primary, 'mailRead'];
  if (['get_mail_reminders', 'get_waiting_replies', 'wait_for_reply'].includes(name)) return [primary, 'mailRead'];
  return [primary];
}

const error = (code, message) => Object.assign(new Error(message), { code });
const denied = () => error('denied', tr('Вызов запрещён настройками доступа MCP'));
const cancelled = () => error('cancelled', tr('Действие MCP отменено пользователем'));

class McpAccess {
  constructor({ limit = 180, clock = () => performance.now(), now = Date.now, initial } = {}) {
    this.modes = normalize(initial);
    this.limit = limit;
    this.clock = clock;
    this.now = now;
    this.calls = [];
    this.events = [];
    this.epoch = 0;
  }
  begin() {
    const now = this.clock();
    while (this.calls.length && now - this.calls[0] >= 60000) this.calls.shift();
    if (this.calls.length >= this.limit) throw error('rateLimited', tr('Слишком много вызовов MCP. Подождите и повторите.'));
    this.calls.push(now);
  }
  record(epoch, event) {
    const { recipients, ...metadata } = event;
    this.events.push({ at: this.now(), ...metadata, ...(epoch === this.epoch && recipients?.length ? { recipients } : {}) });
    if (this.events.length > 500) this.events.shift();
  }
  recent(limit = 100) {
    const earliest = this.now() - 86400000;
    this.events = this.events.filter(event => event.at >= earliest);
    return this.events.slice(-limit).reverse();
  }
  retire() {
    this.epoch++;
    this.events = this.events.map(({ recipients, ...metadata }) => metadata);
  }
}

module.exports = { McpAccess, labels, modes, defaults, normalize, toolClasses, error, denied, cancelled };
