/* Agent management component — shared between admin and employee views. */
var h = React.createElement;

function AdminAgents({ authFetch, currentUser }) {
  const [agents, setAgents] = useState([]);
  const [skills, setSkills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedAgent, setSelectedAgent] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', description: '', avatar: '' });
  const [editSkills, setEditSkills] = useState([]);
  const [saving, setSaving] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ name: '', description: '', avatar: '🤖', skill_names: [] });
  const [message, setMessage] = useState(null);

  var isAdmin = currentUser && currentUser.role_id === 'role-admin';

  var showMsg = function(text, type) {
    setMessage({ text: text, type: type || 'info' });
    setTimeout(function() { setMessage(null); }, 3000);
  };

  var loadAgents = function() {
    setLoading(true);
    var params = new URLSearchParams();
    if (typeFilter) params.set('type_filter', typeFilter);
    if (statusFilter) params.set('status_filter', statusFilter);
    var url = '/api/admin/agents?' + params.toString();
    authFetch(url).then(function(r) { return r.json(); }).then(function(data) {
      setAgents(data.agents || []);
      setLoading(false);
    }).catch(function() { setLoading(false); });
  };

  var loadSkills = function() {
    authFetch('/api/admin/skills').then(function(r) { return r.json(); }).then(function(data) {
      setSkills(Array.isArray(data) ? data : (Array.isArray(data.skills) ? data.skills : []));
    }).catch(function() {});
  };

  useEffect(function() { loadAgents(); }, [typeFilter, statusFilter]);
  useEffect(function() { loadSkills(); }, []);

  var getTypeLabel = function(a) {
    if (a.is_digital_twin) return { text: '数字分身', cls: 'agent-type-twin' };
    if (a.is_public) return { text: '公用', cls: 'agent-type-public' };
    return { text: '私有', cls: 'agent-type-private' };
  };

  var getStatusLabel = function(a) {
    return a.is_active ? { text: '已激活', cls: 'agent-status-active' } : { text: '已停用', cls: 'agent-status-inactive' };
  };

  var getRunModeLabel = function(a) {
    return a.run_mode === 'local' ? { text: '💻 本地', cls: '' } : { text: '☁️ 云端', cls: '' };
  };

  var openDetail = function(agent) {
    setSelectedAgent(agent);
    setEditForm({ name: agent.name, description: agent.description || '', avatar: agent.avatar || '🤖', run_mode: agent.run_mode || 'cloud' });
    setEditSkills(agent.skills || []);
  };

  var closeDetail = function() { setSelectedAgent(null); setEditForm({ name: '', description: '', avatar: '🤖', run_mode: 'cloud' }); setEditSkills([]); };

  var saveAgent = async function() {
    setSaving(true);
    try {
      var res = await authFetch('/api/admin/agents/' + selectedAgent.id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      if (res.ok) {
        var skillsRes = await authFetch('/api/admin/agents/' + selectedAgent.id + '/skills', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ skill_names: editSkills }),
        });
        if (skillsRes.ok) {
          showMsg('保存成功', 'success');
          loadAgents();
        }
      } else {
        var data = await res.json();
        showMsg(data.detail || '保存失败', 'error');
      }
    } catch (e) { showMsg('保存失败', 'error'); }
    setSaving(false);
  };

  var toggleActivation = async function(agent) {
    try {
      var res = await authFetch('/api/admin/agents/' + agent.id + '/activate', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !agent.is_active }),
      });
      if (res.ok) {
        showMsg(agent.is_active ? '已停用' : '已激活', 'success');
        loadAgents();
        if (selectedAgent && selectedAgent.id === agent.id) {
          setSelectedAgent(function(prev) { return prev ? { ...prev, is_active: !prev.is_active } : prev; });
        }
      } else {
        var data = await res.json();
        showMsg(data.detail || '操作失败', 'error');
      }
    } catch (e) { showMsg('操作失败', 'error'); }
  };

  var deleteAgent = async function(agent) {
    if (!confirm('确定删除智能体「' + agent.name + '」？此操作不可撤销。')) return;
    try {
      var res = await authFetch('/api/admin/agents/' + agent.id, { method: 'DELETE' });
      if (res.ok) {
        showMsg('已删除', 'success');
        closeDetail();
        loadAgents();
      } else {
        var data = await res.json();
        showMsg(data.detail || '删除失败', 'error');
      }
    } catch (e) { showMsg('删除失败', 'error'); }
  };

  var createAgent = async function() {
    if (!createForm.name.trim()) return;
    setSaving(true);
    try {
      var res = await authFetch('/api/admin/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createForm),
      });
      if (res.ok) {
        showMsg('创建成功', 'success');
        setShowCreate(false);
        setCreateForm({ name: '', description: '', avatar: '🤖', skill_names: [] });
        loadAgents();
      } else {
        var data = await res.json();
        showMsg(data.detail || '创建失败', 'error');
      }
    } catch (e) { showMsg('创建失败', 'error'); }
    setSaving(false);
  };

  var toggleEditSkill = function(skillId) {
    setEditSkills(function(prev) {
      return prev.indexOf(skillId) >= 0 ? prev.filter(function(s) { return s !== skillId; }) : [...prev, skillId];
    });
  };

  var toggleCreateSkill = function(skillId) {
    setCreateForm(function(f) {
      var prev = f.skill_names || [];
      return { ...f, skill_names: prev.indexOf(skillId) >= 0 ? prev.filter(function(s) { return s !== skillId; }) : [...prev, skillId] };
    });
  };

  var filteredAgents = agents.filter(function(a) {
    if (searchText) {
      var q = searchText.toLowerCase();
      if (a.name.toLowerCase().indexOf(q) < 0 && (a.description || '').toLowerCase().indexOf(q) < 0) return false;
    }
    return true;
  });

  // ─── List view ───
  if (!selectedAgent) {
    return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
      // Toolbar
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px', flexWrap: 'wrap' } },
        h('input', {
          type: 'text', placeholder: '搜索智能体...', value: searchText,
          onChange: function(e) { setSearchText(e.target.value); },
          style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, flex: 1, minWidth: 150, maxWidth: 280, boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)' }
        }),
        h('select', {
          value: typeFilter, onChange: function(e) { setTypeFilter(e.target.value); },
          style: selectStyle()
        },
          h('option', { value: '' }, '全部类型'),
          h('option', { value: 'public' }, '公用智能体'),
          h('option', { value: 'private' }, '私有智能体'),
          h('option', { value: 'twin' }, '数字分身')
        ),
        h('select', {
          value: statusFilter, onChange: function(e) { setStatusFilter(e.target.value); },
          style: selectStyle()
        },
          h('option', { value: '' }, '全部状态'),
          h('option', { value: 'active' }, '已激活'),
          h('option', { value: 'inactive' }, '已停用')
        ),
        isAdmin ? h('button', {
          className: 'admin-btn admin-btn-primary',
          onClick: function() { setShowCreate(true); },
          style: { marginLeft: 'auto' }
        }, '+ 创建公用智能体') : null
      ),
      // Card grid
      h('div', { style: { flex: 1, overflow: 'auto', padding: '16px' } },
        loading ? h('div', { style: { textAlign: 'center', padding: 40, color: 'var(--text-muted)' } }, '加载中...')
        : filteredAgents.length === 0 ? h('div', { style: { textAlign: 'center', padding: 40, color: 'var(--text-muted)' } }, '暂无智能体')
        : h('div', { className: 'role-cards' },
          filteredAgents.map(function(a) {
            var typeInfo = getTypeLabel(a);
            var statusInfo = getStatusLabel(a);
            var runModeInfo = getRunModeLabel(a);
            return h('div', {
              key: a.id, className: 'role-card',
              onClick: function() { openDetail(a); }
            },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 } },
                h('span', { style: { fontSize: 28 } }, a.avatar || '🤖'),
                h('div', { style: { flex: 1, minWidth: 0 } },
                  h('div', { className: 'role-name' }, a.name),
                  a.owner_name ? h('div', { style: { fontSize: 12, color: 'var(--text-muted)' } }, '所属: ' + a.owner_name) : null
                )
              ),
              h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 } },
                h('span', { className: 'agent-type-tag ' + typeInfo.cls }, typeInfo.text),
                h('span', { className: 'agent-status-tag ' + statusInfo.cls }, statusInfo.text),
                runModeInfo.text ? h('span', { className: 'agent-runmode-tag' }, runModeInfo.text) : null
              ),
              a.skills && a.skills.length > 0 ? h('div', { style: { fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 4, flexWrap: 'wrap' } },
                a.skills.slice(0, 3).map(function(sk) {
                  return h('span', { key: sk, style: { padding: '1px 6px', background: 'var(--surface-secondary)', borderRadius: 4, fontSize: 11 } }, sk);
                }),
                a.skills.length > 3 ? h('span', { style: { color: 'var(--text-muted)', fontSize: 11 } }, '+' + (a.skills.length - 3)) : null
              ) : h('div', { style: { fontSize: 12, color: 'var(--text-muted)' } }, '未配置技能'),
              a.is_digital_twin && !statusFilter ? h('div', { style: { fontSize: 11, color: 'var(--text-muted)', marginTop: 4 } }, '技能继承自员工') : null
            );
          })
        )
      ),
      // Create modal
      showCreate ? h('div', { className: 'modal-overlay', onClick: function() { setShowCreate(false); } },
        h('div', { className: 'modal-content', style: { maxWidth: 500 }, onClick: function(e) { e.stopPropagation(); } },
          h('h3', null, '创建公用智能体'),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '名称 *'),
            h('input', { className: 'admin-form-input', value: createForm.name, onChange: function(e) { setCreateForm(function(f) { return { ...f, name: e.target.value }; }); }, placeholder: '智能体名称' })
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '描述'),
            h('input', { className: 'admin-form-input', value: createForm.description, onChange: function(e) { setCreateForm(function(f) { return { ...f, description: e.target.value }; }); }, placeholder: '智能体描述' })
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '头像'),
            h('input', { className: 'admin-form-input', value: createForm.avatar, onChange: function(e) { setCreateForm(function(f) { return { ...f, avatar: e.target.value }; }); }, placeholder: '🤖' })
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '技能配置'),
            h('div', { className: 'admin-checkbox-grid' },
              skills.length === 0 ? h('div', { style: { color: 'var(--text-muted)', fontSize: 13 } }, '暂无可用技能')
              : skills.map(function(s) {
                  var sid = s.id || s.skill_id || s.name;
                  return h('label', { key: sid, className: 'admin-checkbox-item' },
                    h('input', { type: 'checkbox', checked: (createForm.skill_names || []).indexOf(sid) >= 0, onChange: function() { toggleCreateSkill(sid); } }),
                    s.name || s.skill_name || sid
                  );
                })
            )
          ),
          h('div', { className: 'modal-actions' },
            h('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowCreate(false); } }, '取消'),
            h('button', { className: 'admin-btn admin-btn-primary', onClick: createAgent, disabled: saving || !createForm.name.trim() },
              saving ? '创建中...' : '创建'
            )
          )
        )
      ) : null,
      // Toast
      message ? h('div', { style: { position: 'fixed', bottom: 20, right: 20, padding: '10px 16px', borderRadius: 8, background: message.type === 'success' ? '#f0fdf4' : '#fef2f2', color: message.type === 'success' ? '#16a34a' : '#dc2626', border: '1px solid ' + (message.type === 'success' ? '#bbf7d0' : '#fecaca'), fontSize: 13, zIndex: 9999 } }, message.text) : null
    );
  }

  // ─── Detail/Edit view ───
  var a = selectedAgent;
  var typeInfo = getTypeLabel(a);
  var isDigitalTwin = a.is_digital_twin;
  var isPublic = a.is_public;

  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', padding: '16px' } },
    // Back button + title
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 } },
      h('button', { className: 'admin-btn admin-btn-secondary', onClick: closeDetail }, '← 返回'),
      h('span', { style: { fontSize: 22 } }, a.avatar || '🤖'),
      h('h3', { style: { fontSize: 16, fontWeight: 600, flex: 1 } }, a.name)
    ),
    // Tags
    h('div', { style: { display: 'flex', gap: 8, marginBottom: 16 } },
      h('span', { className: 'agent-type-tag ' + typeInfo.cls }, typeInfo.text),
      h('span', { className: 'agent-status-tag ' + getStatusLabel(a).cls }, getStatusLabel(a).text),
      h('span', { className: 'agent-runmode-tag' }, getRunModeLabel(a).text)
    ),
    // Edit form
    h('div', { className: 'admin-form', style: { maxWidth: 500 } },
      h('div', { className: 'admin-form-group' },
        h('label', { className: 'admin-form-label' }, '名称'),
        h('input', { className: 'admin-form-input', value: editForm.name, onChange: function(e) { setEditForm(function(f) { return { ...f, name: e.target.value }; }); } })
      ),
      h('div', { className: 'admin-form-group' },
        h('label', { className: 'admin-form-label' }, '描述'),
        h('input', { className: 'admin-form-input', value: editForm.description, onChange: function(e) { setEditForm(function(f) { return { ...f, description: e.target.value }; }); } })
      ),
      h('div', { className: 'admin-form-group' },
        h('label', { className: 'admin-form-label' }, '头像（Emoji）'),
        h('input', { className: 'admin-form-input', value: editForm.avatar, onChange: function(e) { setEditForm(function(f) { return { ...f, avatar: e.target.value }; }); } })
      ),
      // Run mode (editable for non-digital-twin)
      !isDigitalTwin ? h('div', { className: 'admin-form-group' },
        h('label', { className: 'admin-form-label' }, '执行模式'),
        h('select', { className: 'admin-select', value: editForm.run_mode || 'cloud', onChange: function(e) { setEditForm(function(f) { return { ...f, run_mode: e.target.value }; }); } },
          h('option', { value: 'cloud' }, '☁️ 云端执行'),
          h('option', { value: 'local' }, '💻 本地执行')
        )
      ) : null,
      // Activate/Deactivate button
      h('div', { className: 'admin-form-group' },
        h('button', {
          className: 'admin-btn ' + (a.is_active ? 'admin-btn-secondary' : 'admin-btn-primary'),
          onClick: function() { toggleActivation(a); },
          style: { marginRight: 8 }
        }, a.is_active ? '停用智能体' : '激活智能体')
      ),
      // Skills configuration (only for non-digital-twin)
      !isDigitalTwin ? h('div', { style: { marginTop: 16 } },
        h('h4', { style: { fontSize: 14, fontWeight: 600, marginBottom: 8 } }, '技能配置'),
        h('div', { className: 'admin-checkbox-grid' },
          skills.length === 0 ? h('div', { style: { color: 'var(--text-muted)', fontSize: 13 } }, '暂无可用技能')
          : skills.map(function(s) {
              var sid = s.id || s.skill_id || s.name;
              return h('label', { key: sid, className: 'admin-checkbox-item' },
                h('input', { type: 'checkbox', checked: editSkills.indexOf(sid) >= 0, onChange: function() { toggleEditSkill(sid); } }),
                s.name || s.skill_name || sid
              );
            })
        )
      ) : h('div', { style: { marginTop: 16, fontSize: 13, color: 'var(--text-muted)', padding: 12, background: 'var(--surface-secondary)', borderRadius: 6 } },
        '数字分身的技能继承自其所属员工，请前往员工详情页配置。'
      ),
      // Timestamps
      h('div', { style: { marginTop: 16, fontSize: 12, color: 'var(--text-muted)' } },
        h('div', null, '创建时间: ' + (a.created_at || '未知')),
        h('div', null, 'ID: ' + a.id)
      ),
      // Action buttons
      h('div', { style: { marginTop: 20, display: 'flex', gap: 8, alignItems: 'center' } },
        h('button', { className: 'admin-btn admin-btn-primary', onClick: saveAgent, disabled: saving },
          saving ? '保存中...' : '保存修改'
        ),
        // Delete button (only for private agents)
        !isPublic && !isDigitalTwin ? h('button', {
          className: 'admin-btn admin-btn-danger',
          onClick: function() { deleteAgent(a); },
          style: { marginLeft: 'auto' }
        }, '删除智能体') : null
      )
    ),
    // Toast
    message ? h('div', { style: { position: 'fixed', bottom: 20, right: 20, padding: '10px 16px', borderRadius: 8, background: message.type === 'success' ? '#f0fdf4' : '#fef2f2', color: message.type === 'success' ? '#16a34a' : '#dc2626', border: '1px solid ' + (message.type === 'success' ? '#bbf7d0' : '#fecaca'), fontSize: 13, zIndex: 9999 } }, message.text) : null
  );
}

function selectStyle() {
  return { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' };
}
