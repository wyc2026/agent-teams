function TasksPage({ authFetch }) {
  var [tasks, setTasks] = useState([]);
  var [loading, setLoading] = useState(true);
  var [filterText, setFilterText] = useState('');
  var [filterStatus, setFilterStatus] = useState('');
  var [filterType, setFilterType] = useState('');
  var [showCreateProject, setShowCreateProject] = useState(null);
  var [showJoinProject, setShowJoinProject] = useState(null);
  var [cpForm, setCpForm] = useState({ name: '', description: '' });
  var [allProjects, setAllProjects] = useState([]);
  var [selectedProjectId, setSelectedProjectId] = useState('');
  var [showCreateTask, setShowCreateTask] = useState(false);
  var [taskForm, setTaskForm] = useState({ title: '', description: '', priority: 'medium', assignee_id: '', work_mode: 'self' });
  var [assignableUsers, setAssignableUsers] = useState([]);

  var loadTasks = useCallback(async function() {
    try {
      var res = await authFetch('/api/my/tasks');
      var data = await res.json();
      setTasks(data.tasks || []);
    } catch (e) {}
    setLoading(false);
  }, [authFetch]);

  var loadProjects = function() {
    authFetch('/api/my/projects').then(function(r) { return r.json(); }).then(function(data) {
      setAllProjects(data.projects || []);
    }).catch(function() {});
  };

  useEffect(function() { loadTasks(); }, [loadTasks]);

  var updateStatus = useCallback(async function(taskId, status) {
    try {
      await authFetch('/api/tasks/' + taskId + '/status', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: status }),
      });
      loadTasks();
    } catch (e) {}
  }, [authFetch, loadTasks]);

  var loadAssignableUsers = function() {
    authFetch('/api/assignable-users').then(function(r) { return r.json(); }).then(function(data) {
      setAssignableUsers(data.assignable_users || []);
    }).catch(function() {});
  };

  var handleCreateTask = async function() {
    if (!taskForm.title.trim()) return;
    try {
      await authFetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: taskForm.title.trim(),
          description: taskForm.description.trim(),
          priority: taskForm.priority,
          assignee_id: taskForm.assignee_id || null,
          work_mode: taskForm.work_mode,
        }),
      });
      setShowCreateTask(false);
      setTaskForm({ title: '', description: '', priority: 'medium', assignee_id: '', work_mode: 'self' });
      loadTasks();
    } catch (e) {}
  };

  var handleCreateProject = async function() {
    if (!cpForm.name.trim()) return;
    try {
      var res = await authFetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: cpForm.name, description: cpForm.description }),
      });
      var data = await res.json();
      // Link task to new project
      await authFetch('/api/tasks/' + showCreateProject, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: data.id }),
      });
      setShowCreateProject(null);
      setCpForm({ name: '', description: '' });
      loadTasks();
    } catch (e) {}
  };

  var handleJoinProject = async function() {
    if (!selectedProjectId) return;
    try {
      await authFetch('/api/tasks/' + showJoinProject, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: selectedProjectId }),
      });
      setShowJoinProject(null);
      setSelectedProjectId('');
      loadTasks();
    } catch (e) {}
  };

  if (loading) {
    return React.createElement('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  var filteredTasks = tasks.filter(function(t) {
    if (filterText && (t.title || '').toLowerCase().indexOf(filterText.toLowerCase()) < 0) return false;
    if (filterStatus === 'active') {
      if (t.status !== 'accepted' && t.status !== 'in_progress') return false;
    } else if (filterStatus && t.status !== filterStatus) {
      return false;
    }
    if (filterType === 'standalone' && t.project_id) return false;
    if (filterType === 'project' && !t.project_id) return false;
    return true;
  });

  var pendingTasks = filteredTasks.filter(function(t) { return t.status === 'pending'; });
  var inProgressTasks = filteredTasks.filter(function(t) { return t.status === 'accepted' || t.status === 'in_progress'; });
  var completedTasks = filteredTasks.filter(function(t) { return t.status === 'completed'; });

  function priorityBadge(priority) {
    if (!priority) return null;
    var labels = { low: '低', medium: '中', high: '高', urgent: '紧急' };
    return React.createElement('span', { className: 'priority-badge priority-' + priority }, labels[priority] || priority);
  }

  function workModeBadge(mode) {
    if (!mode || mode === 'self') return null;
    var labels = { assisted: '🤝 协作', delegated: '🤖 授权' };
    return React.createElement('span', { style: { fontSize: 11, padding: '1px 6px', borderRadius: 4, background: mode === 'assisted' ? '#f0fdf4' : '#fef3c7', color: mode === 'assisted' ? '#16a34a' : '#d97706', marginLeft: 6 } }, labels[mode] || mode);
  }

  function renderTask(t) {
    var actionBtn = null;
    var tid = t.id || t.task_id;
    if (!t.project_id) {
      // Task without project — show create/join buttons
      actionBtn = React.createElement(React.Fragment, null,
        React.createElement('button', { className: 'task-btn', onClick: function(e) { e.stopPropagation(); setShowCreateProject(tid); } }, '创建项目'),
        React.createElement('button', { className: 'task-btn', onClick: function(e) { e.stopPropagation(); loadProjects(); setShowJoinProject(tid); } }, '加入项目')
      );
    } else if (t.status === 'pending') {
      actionBtn = React.createElement('button', { className: 'task-btn primary', onClick: function() { updateStatus(tid, 'accepted'); } }, '接受');
    } else if (t.status === 'accepted') {
      actionBtn = React.createElement('button', { className: 'task-btn primary', onClick: function() { updateStatus(tid, 'in_progress'); } }, '开始执行');
    } else if (t.status === 'in_progress') {
      actionBtn = React.createElement('button', { className: 'task-btn primary', onClick: function() { updateStatus(tid, 'completed'); } }, '完成');
    } else if (t.status === 'completed') {
      actionBtn = React.createElement('span', { style: { color: '#16a34a', fontSize: 16 } }, '✓');
    }
    return React.createElement('div', { key: tid, className: 'task-card' },
      React.createElement('div', { className: 'task-title' },
        t.title || '任务',
        priorityBadge(t.priority),
        workModeBadge(t.work_mode)
      ),
      React.createElement('div', { className: 'task-meta' },
        (t.project_title ? '📁 ' + t.project_title + ' · ' : '') +
        (t.assignee_name ? '👤 ' + t.assignee_name + ' · ' : '') +
        (t.creator_name || '') +
        (t.created_at ? ' · ' + new Date(t.created_at).toLocaleDateString() : '')
      ),
      t.description ? React.createElement('div', { className: 'task-desc' }, t.description) : null,
      React.createElement('div', { className: 'task-actions' }, actionBtn)
    );
  }

  function taskGroup(title, items) {
    if (items.length === 0) return null;
    return React.createElement('div', { className: 'task-group' },
      React.createElement('div', { className: 'task-group-title' }, title + ' (' + items.length + ')'),
      React.createElement('div', { className: 'task-grid' }, items.map(renderTask))
    );
  }

  return React.createElement('div', { className: 'tasks-page' },
    React.createElement('div', { className: 'page-header' },
      React.createElement('h2', null, '我的任务'),
      React.createElement('button', { className: 'create-btn', onClick: function() { loadAssignableUsers(); setShowCreateTask(true); } }, '+ 创建任务')
    ),
    // Filter bar
    React.createElement('div', { style: { display: 'flex', gap: 8, marginBottom: 16 } },
      React.createElement('input', {
        type: 'text', placeholder: '搜索任务...', value: filterText,
        onChange: function(e) { setFilterText(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, width: 'auto', maxWidth: 320, boxSizing: 'border-box', background: 'var(--bg)', color: 'var(--text)' }
      }),
      React.createElement('select', {
        value: filterType,
        onChange: function(e) { setFilterType(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
      },
        React.createElement('option', { value: '' }, '全部类型'),
        React.createElement('option', { value: 'standalone' }, '独立任务'),
        React.createElement('option', { value: 'project' }, '项目任务')
      ),
      React.createElement('select', {
        value: filterStatus,
        onChange: function(e) { setFilterStatus(e.target.value); },
        style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
      },
        React.createElement('option', { value: '' }, '全部状态'),
        React.createElement('option', { value: 'pending' }, '待接受'),
        React.createElement('option', { value: 'active' }, '进行中'),
        React.createElement('option', { value: 'completed' }, '已完成')
      )
    ),
    taskGroup('待接受', pendingTasks),
    taskGroup('进行中', inProgressTasks),
    taskGroup('已完成', completedTasks),
    tasks.length === 0 ? React.createElement('div', { style: { padding: 40, textAlign: 'center', color: 'var(--text-muted)' } }, '暂无任务') : null,
    // Create Project Modal
    showCreateProject ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowCreateProject(null); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '从任务创建项目'),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '项目名称'),
          React.createElement('input', { value: cpForm.name, onChange: function(e) { setCpForm(function(f) { return { ...f, name: e.target.value }; }); }, placeholder: '输入项目名称' })
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '项目描述'),
          React.createElement('textarea', { value: cpForm.description, onChange: function(e) { setCpForm(function(f) { return { ...f, description: e.target.value }; }); }, placeholder: '输入项目描述', rows: 3 })
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowCreateProject(null); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: handleCreateProject, disabled: !cpForm.name.trim() }, '创建')
        )
      )
    ) : null,
    // Join Project Modal
    showJoinProject ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowJoinProject(null); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '将任务加入已有项目'),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '选择项目'),
          React.createElement('select', {
            value: selectedProjectId,
            onChange: function(e) { setSelectedProjectId(e.target.value); },
            style: { width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
          },
            React.createElement('option', { value: '' }, '-- 请选择项目 --'),
            allProjects.map(function(p) {
              return React.createElement('option', { key: p.id, value: p.id }, p.title || p.name || '');
            })
          )
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowJoinProject(null); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: handleJoinProject, disabled: !selectedProjectId }, '加入')
        )
      )
    ) : null,
    // Create Task Modal
    showCreateTask ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowCreateTask(false); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '创建任务'),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '任务名称'),
          React.createElement('input', { value: taskForm.title, onChange: function(e) { setTaskForm(function(f) { return { ...f, title: e.target.value }; }); }, placeholder: '输入任务名称' })
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '任务描述'),
          React.createElement('textarea', { value: taskForm.description, onChange: function(e) { setTaskForm(function(f) { return { ...f, description: e.target.value }; }); }, placeholder: '输入任务描述', rows: 3 })
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '优先级'),
          React.createElement('select', {
            value: taskForm.priority,
            onChange: function(e) { setTaskForm(function(f) { return { ...f, priority: e.target.value }; }); },
            style: { width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
          },
            React.createElement('option', { value: 'low' }, '低'),
            React.createElement('option', { value: 'medium' }, '中'),
            React.createElement('option', { value: 'high' }, '高'),
            React.createElement('option', { value: 'urgent' }, '紧急')
          )
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '工作模式'),
          React.createElement('select', {
            value: taskForm.work_mode,
            onChange: function(e) { setTaskForm(function(f) { return { ...f, work_mode: e.target.value }; }); },
            style: { width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
          },
            React.createElement('option', { value: 'self' }, '本人执行'),
            React.createElement('option', { value: 'assisted' }, '与数字分身协作'),
            React.createElement('option', { value: 'delegated' }, '授权数字分身独立完成')
          )
        ),
        React.createElement('div', { className: 'form-group' },
          React.createElement('label', null, '执行人'),
          React.createElement('select', {
            value: taskForm.assignee_id,
            onChange: function(e) { setTaskForm(function(f) { return { ...f, assignee_id: e.target.value }; }); },
            style: { width: '100%', padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
          },
            React.createElement('option', { value: '' }, '-- 请选择执行人 --'),
            assignableUsers.filter(function(u) { return !u.is_agent; }).map(function(u) {
              return React.createElement('option', { key: u.id, value: u.id }, (u.display_name || u.username) + ' (员工)');
            }),
            assignableUsers.filter(function(u) { return u.is_agent && u.is_digital_twin; }).length > 0
              ? React.createElement('optgroup', { label: '我的数字分身' },
                  assignableUsers.filter(function(u) { return u.is_agent && u.is_digital_twin; }).map(function(u) {
                    return React.createElement('option', { key: u.id, value: u.id }, (u.avatar || '🧑‍💻') + ' ' + u.name);
                  })
                )
              : null,
            assignableUsers.filter(function(u) { return u.is_agent && !u.is_digital_twin; }).length > 0
              ? React.createElement('optgroup', { label: 'AI 助手' },
                  assignableUsers.filter(function(u) { return u.is_agent && !u.is_digital_twin; }).map(function(u) {
                    return React.createElement('option', { key: u.id, value: u.id }, (u.avatar || '🤖') + ' ' + u.name);
                  })
                )
              : null
          )
        ),
        React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowCreateTask(false); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: handleCreateTask, disabled: !taskForm.title.trim() }, '创建')
        )
      )
    ) : null
  );
}

// =======================================================================
// ProjectDetailView (sub-component of ProjectsPage) — tasks + file management
// =======================================================================
