# Odoo server action 1868. The Make gateway passes the verified LINE identity.
ctx = env.context
line_id = ctx.get('line_verified_user_id')
month = ctx.get('line_report_month')
if not env.user.has_group('base.group_system') or not line_id:
    raise UserError('未取得老闆月報權限。')
if not isinstance(month, str) or len(month) != 7:
    raise UserError('請選擇正確的查詢月份。')
try:
    month_start = datetime.date.fromisoformat(month + '-01')
    next_month = month_start + dateutil.relativedelta.relativedelta(months=1)
except Exception:
    raise UserError('請選擇正確的查詢月份。')
if month_start.isoformat() != month + '-01':
    raise UserError('請選擇正確的查詢月份。')

staff = env['hr.employee'].with_context(lang='zh_TW')
owner = staff.search([('active', '=', True), ('x_studio_char_2', '=', line_id), ('x_studio_boolean_1', '=', True)], limit=2)
if owner.ids != [4] or owner.name != 'BOSS_test' or owner.company_id.id not in env.user.company_ids.ids:
    raise UserError('未取得老闆月報權限。')

role_field = 'x_studio_selection_2'
access_field = 'x_studio_selection_3'
region_field = 'x_studio_selection_1'
meta = staff.fields_get([role_field, access_field, region_field], ['selection'])
roles = dict(meta[role_field]['selection'])
rights = dict(meta[access_field]['selection'])
region_labels = dict(meta[region_field]['selection'])
if roles.get(owner[role_field]) != '老闆' or rights.get(owner[access_field]) != '全公司':
    raise UserError('未取得老闆月報權限。')

company_id = owner.company_id.id
staff = staff.with_context(allowed_company_ids=[company_id], active_test=False)
company_people = staff.search([('company_id', '=', company_id)], order='name, id')
report = env['x_1216'].with_context(allowed_company_ids=[company_id], lang='zh_TW')
company_options = report.fields_get(['x_studio_'], ['selection'])['x_studio_']['selection']
company_keys = [key for key, label in company_options if label == '捷旭']
currency_field = report.fields_get(['x_studio_monetary_1'], ['currency_field'])['x_studio_monetary_1'].get('currency_field')
currency = env['res.currency'].search([('name', '=', 'TWD')], limit=1)
if len(company_keys) != 1 or not currency_field or not currency:
    raise UserError('請先核對跟刀業績的公司與幣別。')
base_domain = [
    ('x_studio_', '=', company_keys[0]),
    ('x_studio_many2one_1', 'in', company_people.ids),
    (currency_field, '=', currency.id),
]

# Calculate six calendar months in one authorized Odoo request.
trend = []
amounts = {}
previous = {}
months_available = min(5, (month_start.year - 1) * 12 + month_start.month - 1)
for offset in range(months_available, -1, -1):
    start = month_start + dateutil.relativedelta.relativedelta(months=-offset)
    end = next_month if offset == 0 else start + dateutil.relativedelta.relativedelta(months=1)
    grouped = report._read_group(
        base_domain + [('x_studio_date_1', '>=', start.isoformat()), ('x_studio_date_1', '<', end.isoformat())],
        ['x_studio_many2one_1'], ['x_studio_monetary_1:sum'],
    )
    month_amounts = {person.id: round(amount or 0, 2) for person, amount in grouped}
    trend.append({'month': start.isoformat()[:7], 'amount': round(sum(month_amounts.values()), 2)})
    if offset == 1:
        previous = month_amounts
    if offset == 0:
        amounts = month_amounts

people = []
teams = {}
regions = {}
for person in company_people:
    if person.id not in amounts and person.id not in previous:
        continue
    amount = amounts.get(person.id, 0)
    prior_amount = previous.get(person.id, 0)
    role = roles.get(person[role_field], '')
    region_key = person[region_field] or ''
    region = regions.setdefault(region_key, {
        'name': region_labels.get(region_key) or '未分區',
        'amount': 0, 'previous': 0, 'people': [],
    })
    region['amount'] += amount
    region['previous'] += prior_amount
    region['people'].append({'name': person.name, 'role': role, 'amount': amount, 'previous': prior_amount})

    if person.id not in amounts:
        continue
    people.append({'name': person.name, 'amount': amount})
    lead = person
    checked_ids = []
    while lead and lead.company_id.id == company_id and lead.id not in checked_ids:
        if roles.get(lead[role_field]) == '主管':
            break
        checked_ids.append(lead.id)
        lead = lead.parent_id
    if not lead or lead.company_id.id != company_id or lead.id in checked_ids:
        lead = False
    key = lead.id if lead else False
    team = teams.setdefault(key, {'name': lead.name if lead else '未分配主管', 'amount': 0, 'salespersonCount': 0})
    team['amount'] += amount
    if role == '業務':
        team['salespersonCount'] += 1
for team in teams.values():
    team['amount'] = round(team['amount'], 2)
for region in regions.values():
    region['amount'] = round(region['amount'], 2)
    region['previous'] = round(region['previous'], 2)

action = {'type': 'ir.actions.client', 'tag': 'jt_line_performance_result', 'params': {
    'ok': True, 'records': [], 'nextCursor': None, 'totalAmount': trend[-1]['amount'],
    'overview': {'scope': 'company', 'scopeLabel': owner.company_id.name, 'pilot': False,
                 'salespeople': people, 'supervisors': list(teams.values()),
                 'ownerReport': {'trend': trend, 'regions': list(regions.values())}}}}
action.update(action['params'])
