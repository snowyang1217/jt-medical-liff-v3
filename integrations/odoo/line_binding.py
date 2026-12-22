# Odoo Studio / hr.employee. Install separate actions with fixed OP and user IDs.
# Never select the operation, reviewer or integration user from RPC context.
OP = 'unconfigured'
# Set to the confirmed Odoo selection keys, never the display name of a user.
OFFICE_KEY = ''
OWNER_KEY = ''
SERVICE = 0
ctx = env.context
external = OP in ('issue', 'preview', 'apply')
if not SERVICE or not OFFICE_KEY or not OWNER_KEY or OFFICE_KEY == OWNER_KEY:
    raise UserError('請先設定獨立的整合帳號與內勤、老闆角色代碼。')
if external:
    if env.uid != SERVICE:
        raise UserError('限整合服務使用。')
elif env.uid == SERVICE or OP not in ('manual', 'approve', 'cancel', 'disable', 'rebind'):
    raise UserError('未授權的操作。')

else:
    if not env.user.active or not env.user.has_group('base.group_user') or env.company.id not in env.user.company_ids.ids:
        raise UserError('限有後台權限的在職內勤與老闆。')
    # Read the operator, never the employee being edited. No client-supplied role.
    operator = env['hr.employee'].sudo().search([
        ('user_id', '=', env.uid), ('company_id', '=', env.company.id), ('active', '=', True)
    ], limit=2)
    if len(operator) != 1 or operator.x_studio_selection_2 not in (OFFICE_KEY, OWNER_KEY):
        raise UserError('限本公司內勤與老闆管理 LINE 綁定。')

def valid(value, length):
    return isinstance(value, str) and len(value) == length and all(c in '0123456789abcdef' for c in value)

def check_line(value):
    if not isinstance(value, str) or not value.startswith('U') or not valid(value[1:], 32):
        raise UserError('請使用經本人核對的 LINE User ID。')

# Dedicated singleton forces concurrent mutations to retry on a fresh snapshot.
if OP != 'preview':
    guard = env['x_jt_binding_lock'].search([], limit=2)
    if len(guard) != 1:
        raise UserError('綁定鎖尚未設定。')
    guard.write({'x_name': str(datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None))})
employees = env['hr.employee'].with_context(active_test=False)
now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
if external:
    digest = ctx.get('line_invite_digest')
    if not valid(digest, 64):
        raise UserError('無效的邀請。')
if OP in ('preview', 'apply'):
    uid = ctx.get('line_verified_user_id')
    check_line(uid)
    person = employees.search([('x_jt_digest', '=', digest)], limit=2)
    if len(person) != 1 or not person.x_jt_until or person.x_jt_until <= now:
        raise UserError('邀請已失效，請聯絡內勤。')
else:
    if not records or len(records) != 1:
        raise UserError('請選擇一名員工。')
    person = records
if not person.active or person.company_id.id != env.company.id or person.company_id.id not in env.user.company_ids.ids:
    raise UserError('無法核對在職狀態或公司。')

clear = {'x_jt_digest': False, 'x_jt_until': False, 'x_jt_pending': False, 'x_jt_input': False}
current = person.x_studio_char_2
enabled = person.x_studio_boolean_1
pending = person.x_jt_pending
values = dict(clear)
status = '待確認'
if OP in ('disable', 'rebind'):
    values['x_studio_boolean_1'] = False
    if OP == 'rebind':
        values['x_studio_char_2'] = False
    status = '已停用' if OP == 'disable' else '舊帳號已解除'
elif OP == 'cancel':
    status = '已取消申請'
else:
    if enabled or current:
        raise UserError('請先核對現有綁定，換綁須先解除舊帳號。')
    if OP == 'approve':
        if not pending or not person.x_jt_until or person.x_jt_until <= now:
            raise UserError('沒有有效的待確認申請。')
        if not person.x_studio_selection_2:
            raise UserError('請先設定人員角色。')
        uid = pending
    elif pending:
        raise UserError('請先取消或審核既有申請。')
    if OP == 'issue':
        if employees.search_count([('x_jt_digest', '=', digest)]):
            raise UserError('請重新產生邀請。')
        values.update({'x_jt_digest': digest, 'x_jt_until': now + datetime.timedelta(minutes=30)})
        status = '待員工申請'
    elif OP == 'preview':
        status = '請核對姓名'
    else:
        if OP == 'manual':
            uid = (person.x_jt_input or '').strip()
        check_line(uid)
        # Restricted service action only. Never disclose conflicting record details.
        if employees.sudo().search_count([('id', '!=', person.id), '|',
                                         ('x_studio_char_2', '=', uid), ('x_jt_pending', '=', uid)]):
            raise UserError('此帳號已綁定或正在審核。')
        if OP == 'approve':
            values.update({'x_studio_char_2': uid, 'x_studio_boolean_1': True})
            status = 'Odoo 已啟用，請驗證 LINE 權限'
        else:
            values.update({'x_jt_pending': uid, 'x_jt_until': now + datetime.timedelta(hours=24)})
if OP != 'preview':
    person.write(values)
    log('LINE binding %s employee=%s actor=%s' % (OP, person.id, env.uid))
if external:
    action = {'status': status}
    if OP == 'preview':
        action['employeeName'] = person.name
else:
    action = {'type': 'ir.actions.client', 'tag': 'display_notification',
              'params': {'title': 'LINE 帳號綁定', 'message': status, 'sticky': True}}
