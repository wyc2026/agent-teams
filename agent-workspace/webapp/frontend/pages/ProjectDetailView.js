function ProjectDetailView({ project, authFetch, onBack }) {
  var h = React.createElement;
  var pid = project.id || project.project_id;
  var [tasks, setTasks] = useState([]);
  var [loading, setLoading] = useState(true);
  // File management state
  var [fileTree, setFileTree] = useState(null);
  var [dataSources, setDataSources] = useState([]);
  var [uploading, setUploading] = useState(false);
  var [dragover, setDragover] = useState(false);
  var dragCnt = useRef(0);
  var fileInputRef = useRef(null);
  var [showDirModal, setShowDirModal] = useState(false);
  var [dirForm, setDirForm] = useState({ name: '', parent: '' });
  var [showDsModal, setShowDsModal] = useState(false);
  var [dsForm, setDsForm] = useState({ name: '', url: '', description: '' });
  var [message, setMessage] = useState(null);
  var [activeTab, setActiveTab] = useState('tasks');
  var [assignableUsers, setAssignableUsers] = useState([]);
  var [showCreateTask, setShowCreateTask] = useState(false);
  var [createTaskForm, setCreateTaskForm] = useState({ title: '', description: '', priority: 'medium', assignee_id: '', work_mode: 'self' });
  var [taskFilterText, setTaskFilterText] = useState('');
  var [taskFilterStatus, setTaskFilterStatus] = useState('');

  var showMsg = function(text, type) {
    setMessage({ text: text, type: type || 'info' });
    setTimeout(function() { setMessage(null); }, 2000);
  };

  useEffect(function() {
    (async function() {
      try {
        var res = await authFetch('/api/tasks?project_id=' + pid);
        var data = await res.json();
        setTasks(data.tasks || []);
      } catch (e) {}
      setLoading(false);
    })();
    // Load file tree
    authFetch('/api/files/projects/' + pid + '/tree').then(function(r) { return r.json(); }).then(function(data) {
      setFileTree(data.tree || []);
    }).catch(function() { setFileTree([]); });
    authFetch('/api/projects/' + pid + '/data-sources').then(function(r) { return r.json(); }).then(function(data) {
      setDataSources(data.sources || []);
    }).catch(function() { setDataSources([]); });
    authFetch('/api/assignable-users').then(function(r) { return r.json(); }).then(function(data) {
      setAssignableUsers(data.assignable_users || []);
    }).catch(function() {});
  }, [pid, authFetch]);

  var updateStatus = useCallback(async function(taskId, status) {
    try {
      await authFetch('/api/tasks/' + taskId + '/status', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: status }),
      });
      var res = await authFetch('/api/tasks?project_id=' + pid);
      var data = await res.json();
      setTasks(data.tasks || []);
    } catch (e) {}
  }, [authFetch, pid]);

  var createTask = async function() {
    if (!createTaskForm.title.trim()) return;
    try {
      await authFetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: pid, title: createTaskForm.title, description: createTaskForm.description, priority: createTaskForm.priority, assignee_id: createTaskForm.assignee_id || null, work_mode: createTaskForm.work_mode }),
      });
      setShowCreateTask(false);
      setCreateTaskForm({ title: '', description: '', priority: 'medium', assignee_id: '', work_mode: 'self' });
      var res = await authFetch('/api/tasks?project_id=' + pid);
      var data = await res.json();
      setTasks(data.tasks || []);
    } catch (e) {}
  };

  // File tree recursive render
  var renderTree = function(nodes) {
    if (!nodes || nodes.length === 0) return null;
    var items = [];
    nodes.forEach(function(node) {
      if (node.type === 'directory') {
        items.push(h('div', { key: node.path, className: 'file-tree-node' },
          h('span', { className: 'toggle' }, '▾'),
          h('span', { className: 'file-icon' }, '📁'),
          h('span', { className: 'file-name' }, node.name)
        ));
        if (node.children) {
          items.push(h('div', { className: 'file-tree-children', key: node.path + '-children' }, renderTree(node.children)));
        }
      } else if (node.type === 'file') {
        var iconMap = { pdf: '📄', doc: '📄', docx: '📄', xls: '📊', xlsx: '📊', png: '🖼', jpg: '🖼', jpeg: '🖼', gif: '🖼', md: '📝', txt: '📝', py: '💻', js: '💻', java: '💻', json: '⚙', yaml: '⚙', yml: '⚙', csv: '📊', zip: '📦', tar: '📦', gz: '📦' };
        var ext = node.name.split('.').pop().toLowerCase();
        var fileIcon = iconMap[ext] || '📎';
        var sizeStr = node.size > 1048576 ? (node.size / 1048576).toFixed(1) + ' MB' : node.size > 1024 ? (node.size / 1024).toFixed(1) + ' KB' : node.size + ' B';
        items.push(h('div', { key: node.path, className: 'file-tree-node' },
          h('span', { className: 'toggle' }),
          h('span', { className: 'file-icon' }, fileIcon),
          h('span', { className: 'file-name' }, node.name),
          h('span', { className: 'file-size' }, sizeStr),
          h('span', { className: 'file-actions' },
            h('button', { onClick: function(e) { e.stopPropagation(); window.open('/api/workspace/files/projects/' + pid + '/' + node.path); }, style: { fontSize: 12 } }, '↓'),
            h('button', { className: 'danger', onClick: function(e) { e.stopPropagation(); if (confirm('确定删除 ' + node.name + ' ?')) { authFetch('/api/files/projects/' + pid + '/files/' + node.path, { method: 'DELETE' }).then(function() { authFetch('/api/files/projects/' + pid + '/tree').then(function(r) { return r.json(); }).then(function(d) { setFileTree(d.tree || []); }); }); } } }, '✕')
          )
        ));
      }
    });
    return items;
  };

  var handleUpload = function(files, directory) {
    if (!files || files.length === 0) return;
    setUploading(true);
    var needReload = false;
    var uploadOne = function(idx) {
      if (idx >= files.length) {
        setUploading(false);
        if (needReload) {
          authFetch('/api/files/projects/' + pid + '/tree').then(function(r) { return r.json(); }).then(function(data) { setFileTree(data.tree || []); });
        }
        return;
      }
      var fd = new FormData();
      fd.append('file', files[idx]);
      if (directory) fd.append('directory', directory);
      authFetch('/api/files/projects/' + pid + '/upload', { method: 'POST', body: fd }).then(function(r) {
        if (r.ok) { needReload = true; showMsg('文件已上传', 'success'); }
        else { showMsg('上传失败', 'error'); }
        uploadOne(idx + 1);
      }).catch(function() { showMsg('上传失败', 'error'); uploadOne(idx + 1); });
    };
    uploadOne(0);
  };

  var onDragEnter = function(e) { e.preventDefault(); dragCnt.current++; if (e.dataTransfer.items && e.dataTransfer.items.length > 0) setDragover(true); };
  var onDragLeave = function(e) { e.preventDefault(); dragCnt.current--; if (dragCnt.current === 0) setDragover(false); };
  var onDragOver = function(e) { e.preventDefault(); };
  var onDrop = function(e) { e.preventDefault(); setDragover(false); dragCnt.current = 0; if (e.dataTransfer.files && e.dataTransfer.files.length > 0) { handleUpload(e.dataTransfer.files, ''); } };

  var members = project.members || [];
  var pendingTasks = tasks.filter(function(t) { return t.status === 'pending'; });
  var inProgressTasks = tasks.filter(function(t) { return t.status === 'accepted' || t.status === 'in_progress'; });
  var completedTasks = tasks.filter(function(t) { return t.status === 'completed'; });

  function priorityBadge(priority) {
    if (!priority) return null;
    var labels = { low: '低', medium: '中', high: '高', urgent: '紧急' };
    return h('span', { className: 'priority-badge priority-' + priority }, labels[priority] || priority);
  }

  function workModeBadge(mode) {
    if (!mode || mode === 'self') return null;
    var labels = { assisted: '🤝 协作', delegated: '🤖 授权' };
    return h('span', { style: { fontSize: 11, padding: '1px 6px', borderRadius: 4, background: mode === 'assisted' ? '#f0fdf4' : '#fef3c7', color: mode === 'assisted' ? '#16a34a' : '#d97706', marginLeft: 6 } }, labels[mode] || mode);
  }

  function renderTask(t) {
    var actionBtn = null;
    var tid = t.id || t.task_id;
    if (t.status === 'pending') {
      actionBtn = h('button', { className: 'task-btn primary', onClick: function() { updateStatus(tid, 'accepted'); } }, '接受');
    } else if (t.status === 'accepted') {
      actionBtn = h('button', { className: 'task-btn primary', onClick: function() { updateStatus(tid, 'in_progress'); } }, '开始执行');
    } else if (t.status === 'in_progress') {
      actionBtn = h('button', { className: 'task-btn primary', onClick: function() { updateStatus(tid, 'completed'); } }, '完成');
    } else if (t.status === 'completed') {
      actionBtn = h('span', { style: { color: '#16a34a', fontSize: 16 } }, '✓');
    }
    return h('div', { key: tid, className: 'task-card' },
      h('div', { className: 'task-info' },
        h('div', { className: 'task-title' },
          t.title || '任务',
          priorityBadge(t.priority),
          workModeBadge(t.work_mode)
        ),
        h('div', { className: 'task-meta' },
          (t.assignee_name ? '👤 ' + t.assignee_name : '') +
          (t.creator_name ? ' · 创建人: ' + t.creator_name : '') +
          (t.created_at ? ' · ' + new Date(t.created_at).toLocaleDateString() : '')
        )
      ),
      h('div', { className: 'task-actions' }, actionBtn)
    );
  }

  function taskGroup(title, items) {
    if (items.length === 0) return null;
    return h('div', { className: 'task-group' },
      h('div', { className: 'task-group-title' }, title + ' (' + items.length + ')'),
      items.map(renderTask)
    );
  }

  var fileCount = fileTree ? (function count(nodes) {
    if (!nodes) return 0;
    var c = 0;
    nodes.forEach(function(n) { if (n.type === 'file') c++; if (n.children) c += count(n.children); });
    return c;
  })(fileTree) : 0;

  return h('div', { className: 'projects-page' },
    h('button', { className: 'back-btn', onClick: onBack }, '← 返回项目列表'),
    h('div', { className: 'project-detail' },
      h('div', { className: 'detail-header' },
        h('h2', { style: { margin: 0 } }, project.name || project.title || ''),
        h('p', { style: { margin: '4px 0 0 0', color: 'var(--text-secondary)' } }, project.description || '暂无描述')
      ),
      // Tab navigation
      h('div', { className: 'project-tabs', style: { display: 'flex', borderBottom: '1px solid var(--border)', marginBottom: 16, marginTop: 12 } },
        h('button', { style: { padding: '10px 20px', cursor: 'pointer', fontSize: 14, fontWeight: activeTab === 'tasks' ? 600 : 400, color: activeTab === 'tasks' ? 'var(--primary)' : 'var(--text-secondary)', background: 'none', border: 'none', borderBottom: activeTab === 'tasks' ? '2px solid var(--primary)' : '2px solid transparent' }, onClick: function() { setActiveTab('tasks'); } }, '📋 任务管理'),
        h('button', { style: { padding: '10px 20px', cursor: 'pointer', fontSize: 14, fontWeight: activeTab === 'files' ? 600 : 400, color: activeTab === 'files' ? 'var(--primary)' : 'var(--text-secondary)', background: 'none', border: 'none', borderBottom: activeTab === 'files' ? '2px solid var(--primary)' : '2px solid transparent' }, onClick: function() { setActiveTab('files'); } }, '📁 文档管理'),
        h('button', { style: { padding: '10px 20px', cursor: 'pointer', fontSize: 14, fontWeight: activeTab === 'datasources' ? 600 : 400, color: activeTab === 'datasources' ? 'var(--primary)' : 'var(--text-secondary)', background: 'none', border: 'none', borderBottom: activeTab === 'datasources' ? '2px solid var(--primary)' : '2px solid transparent' }, onClick: function() { setActiveTab('datasources'); } }, '🔗 数据源'),
        h('button', { style: { padding: '10px 20px', cursor: 'pointer', fontSize: 14, fontWeight: activeTab === 'members' ? 600 : 400, color: activeTab === 'members' ? 'var(--primary)' : 'var(--text-secondary)', background: 'none', border: 'none', borderBottom: activeTab === 'members' ? '2px solid var(--primary)' : '2px solid transparent' }, onClick: function() { setActiveTab('members'); } }, '👥 成员')
      ),
      // ── Tab: Tasks ──
      activeTab === 'tasks' ? h(React.Fragment, null,
        // Task filter bar
        h('div', { style: { display: 'flex', gap: 8, marginBottom: 12 } },
          h('input', {
            type: 'text', placeholder: '搜索任务...',
            value: taskFilterText,
            onChange: function(e) { setTaskFilterText(e.target.value); },
            style: { padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, flex: 1, maxWidth: 320, background: 'var(--bg)', color: 'var(--text)' }
          }),
          h('select', {
            value: taskFilterStatus,
            onChange: function(e) { setTaskFilterStatus(e.target.value); },
            style: { padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg)', color: 'var(--text)' }
          },
            h('option', { value: '' }, '全部状态'),
            h('option', { value: 'pending' }, '待接受'),
            h('option', { value: 'in_progress' }, '进行中'),
            h('option', { value: 'completed' }, '已完成')
          )
        ),
        loading
          ? h('div', { style: { padding: 24, textAlign: 'center', color: 'var(--text-secondary)' } }, '加载任务中...')
          : h(React.Fragment, null,
              taskGroup('待接受', pendingTasks),
              taskGroup('进行中', inProgressTasks),
              taskGroup('已完成', completedTasks),
              tasks.length === 0 ? h('div', { style: { padding: 24, textAlign: 'center', color: 'var(--text-muted)' } }, '暂无任务') : null
            ),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 16 } },
          h('button', { className: 'admin-btn admin-btn-primary', onClick: function() { setShowCreateTask(true); } }, '+ 创建任务')
        )
      ) : null,
      // ── Tab: Files ──
      activeTab === 'files' ? h('div', null,
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 } },
          h('h3', { style: { margin: 0, fontSize: 15, fontWeight: 600 } }, '文件 (' + fileCount + ' 个)'),
          h('div', { style: { display: 'flex', gap: 6 } },
            h('button', { className: 'admin-btn', style: { fontSize: 12, padding: '4px 10px' }, onClick: function() { window.open('/api/files/projects/' + pid + '/download'); } }, '⬇ 下载全部'),
            h('button', { className: 'admin-btn', style: { fontSize: 12, padding: '4px 10px' }, onClick: function() { fileInputRef.current && fileInputRef.current.click(); } }, '⬆ 上传文件'),
            h('button', { className: 'admin-btn', style: { fontSize: 12, padding: '4px 10px' }, onClick: function() { setShowDirModal(true); } }, '📁 新建目录')
          )
        ),
        h('input', { ref: fileInputRef, type: 'file', style: { display: 'none' }, onChange: function(e) { if (e.target.files && e.target.files[0]) { handleUpload(e.target.files, ''); e.target.value = ''; } } }),
        h('div', {
          className: 'file-upload-zone' + (dragover ? ' dragover' : ''),
          onDragEnter: onDragEnter, onDragLeave: onDragLeave, onDragOver: onDragOver, onDrop: onDrop,
          onClick: function() { fileInputRef.current && fileInputRef.current.click(); }
        }, uploading ? '上传中...' : (dragover ? '⬇ 释放上传' : '⬇ 拖拽文件到此处上传或点击选择')),
        h('div', { className: 'file-tree' },
          fileTree && fileTree.length > 0 ? renderTree(fileTree)
            : h('div', { style: { padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 } }, '暂无文件')
        )
      ) : null,
      // ── Tab: Data Sources ──
      activeTab === 'datasources' ? h('div', null,
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 } },
          h('h3', { style: { margin: 0, fontSize: 15, fontWeight: 600 } }, '🔗 外部数据源 (' + dataSources.length + ')'),
          h('button', { className: 'admin-btn', style: { fontSize: 12, padding: '4px 10px' }, onClick: function() { setShowDsModal(true); } }, '+ 添加数据源')
        ),
        dataSources.length === 0 ? h('div', { style: { fontSize: 13, color: 'var(--text-muted)', padding: '20px 0', textAlign: 'center' } }, '暂无数据源')
        : dataSources.map(function(ds) {
          return h('div', { key: ds.id, className: 'data-source-item' },
            h('span', { className: 'ds-name' }, ds.name),
            h('span', { className: 'ds-url' }, ds.url),
            h('span', { className: 'ds-delete', onClick: function() { authFetch('/api/projects/data-sources/' + ds.id, { method: 'DELETE' }).then(function() { return authFetch('/api/projects/' + pid + '/data-sources'); }).then(function(r) { return r.json(); }).then(function(d) { setDataSources(d.sources || []); }); } }, '✖')
          );
        })
      ) : null,
      // ── Tab: Members ──
      activeTab === 'members' ? h('div', null,
        h('h3', { style: { fontSize: 15, fontWeight: 600, marginBottom: 12 } }, '项目成员 (' + members.length + ')'),
        members.length === 0
          ? h('div', { style: { fontSize: 13, color: 'var(--text-muted)', padding: '20px 0', textAlign: 'center' } }, '暂无成员')
          : h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
              members.map(function(m, i) {
                return h('span', { key: i, className: 'member-chip' },
                  m.display_name || m.username || m.name || '成员',
                  m.role ? h('span', { style: { fontSize: 11, color: 'var(--text-muted)', marginLeft: 4 } }, '(' + m.role + ')') : null
                );
              })
            )
      ) : null,
      // ── Common Modals ──
      showDsModal ? h('div', { className: 'modal-overlay', onClick: function() { setShowDsModal(false); } },
        h('div', { className: 'modal-content', style: { maxWidth: 400 }, onClick: function(e) { e.stopPropagation(); } },
          h('h3', null, '添加数据源'),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '名称'),
            h('input', { className: 'admin-form-input', value: dsForm.name, onChange: function(e) { setDsForm(function(f) { return { ...f, name: e.target.value }; }); }, placeholder: '数据源名称' })
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, 'URL'),
            h('input', { className: 'admin-form-input', value: dsForm.url, onChange: function(e) { setDsForm(function(f) { return { ...f, url: e.target.value }; }); }, placeholder: 'https://...' })
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '描述'),
            h('input', { className: 'admin-form-input', value: dsForm.description, onChange: function(e) { setDsForm(function(f) { return { ...f, description: e.target.value }; }); }, placeholder: '可选描述' })
          ),
          h('div', { className: 'modal-actions' },
            h('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowDsModal(false); } }, '取消'),
            h('button', { className: 'admin-btn admin-btn-primary', onClick: function() {
              authFetch('/api/projects/' + pid + '/data-sources', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dsForm),
              }).then(function(r) {
                if (r.ok) {
                  showMsg('数据源已添加', 'success');
                  setDsForm({ name: '', url: '', description: '' });
                  setShowDsModal(false);
                  return authFetch('/api/projects/' + pid + '/data-sources');
                }
              }).then(function(r) { if (r) { r.json().then(function(d) { setDataSources(d.sources || []); }); } });
            } }, '添加')
          )
        )
      ) : null,
      showDirModal ? h('div', { className: 'modal-overlay', onClick: function() { setShowDirModal(false); } },
        h('div', { className: 'modal-content', style: { maxWidth: 400 }, onClick: function(e) { e.stopPropagation(); } },
          h('h3', null, '新建目录'),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '目录名称'),
            h('input', { className: 'admin-form-input', value: dirForm.name, onChange: function(e) { setDirForm(function(f) { return { ...f, name: e.target.value }; }); }, placeholder: '例如: 测试报告' })
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '父目录（可选）'),
            h('input', { className: 'admin-form-input', value: dirForm.parent, onChange: function(e) { setDirForm(function(f) { return { ...f, parent: e.target.value }; }); }, placeholder: '留空则在项目根目录创建' })
          ),
          h('div', { className: 'modal-actions' },
            h('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowDirModal(false); } }, '取消'),
            h('button', { className: 'admin-btn admin-btn-primary', onClick: function() {
              authFetch('/api/files/directories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_id: pid, name: dirForm.name, parent: dirForm.parent }),
              }).then(function(r) {
                if (r.ok) {
                  showMsg('目录已创建', 'success');
                  setShowDirModal(false);
                  setDirForm({ name: '', parent: '' });
                  return authFetch('/api/files/projects/' + pid + '/tree');
                }
              }).then(function(r) { if (r) { r.json().then(function(d) { setFileTree(d.tree || []); }); } });
            } }, '创建')
          )
        )
      ) : null,
      // ── Create Task Modal ──
      showCreateTask ? h('div', { className: 'modal-overlay', onClick: function() { setShowCreateTask(false); } },
        h('div', { className: 'modal-content', style: { maxWidth: 480 }, onClick: function(e) { e.stopPropagation(); } },
          h('h3', null, '创建任务'),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '任务名称 *'),
            h('input', { className: 'admin-form-input', value: createTaskForm.title, onChange: function(e) { setCreateTaskForm(function(f) { return { ...f, title: e.target.value }; }); }, placeholder: '输入任务名称' })
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '描述'),
            h('textarea', { className: 'admin-form-input', rows: 3, value: createTaskForm.description, onChange: function(e) { setCreateTaskForm(function(f) { return { ...f, description: e.target.value }; }); }, placeholder: '任务描述（可选）' })
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '优先级'),
            h('select', { className: 'admin-form-input', value: createTaskForm.priority, onChange: function(e) { setCreateTaskForm(function(f) { return { ...f, priority: e.target.value }; }); } },
              h('option', { value: 'low' }, '低'),
              h('option', { value: 'medium' }, '中'),
              h('option', { value: 'high' }, '高'),
              h('option', { value: 'urgent' }, '紧急')
            )
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '工作模式'),
            h('select', { className: 'admin-form-input', value: createTaskForm.work_mode, onChange: function(e) { setCreateTaskForm(function(f) { return { ...f, work_mode: e.target.value }; }); } },
              h('option', { value: 'self' }, '本人执行'),
              h('option', { value: 'assisted' }, '与数字分身协作'),
              h('option', { value: 'delegated' }, '授权数字分身独立完成')
            )
          ),
          h('div', { className: 'admin-form-group' },
            h('label', { className: 'admin-form-label' }, '负责人'),
            h('select', { className: 'admin-form-input', value: createTaskForm.assignee_id, onChange: function(e) { setCreateTaskForm(function(f) { return { ...f, assignee_id: e.target.value }; }); } },
              h('option', { value: '' }, '未指派'),
              assignableUsers.filter(function(u) { return !u.is_agent; }).map(function(u) {
                return h('option', { key: u.id, value: u.id }, u.name + ' (员工)');
              }),
              assignableUsers.filter(function(u) { return u.is_agent && u.is_digital_twin; }).length > 0
                ? h('optgroup', { label: '我的数字分身' },
                    assignableUsers.filter(function(u) { return u.is_agent && u.is_digital_twin; }).map(function(a) {
                      return h('option', { key: a.id, value: a.id }, (a.avatar || '🧑‍💻') + ' ' + a.name);
                    })
                  )
                : null,
              assignableUsers.filter(function(u) { return u.is_agent && !u.is_digital_twin; }).length > 0
                ? h('optgroup', { label: 'AI 助手' },
                    assignableUsers.filter(function(u) { return u.is_agent && !u.is_digital_twin; }).map(function(a) {
                      return h('option', { key: a.id, value: a.id }, (a.avatar || '🤖') + ' ' + a.name);
                    })
                  )
                : null
            )
          ),
          h('div', { className: 'modal-actions' },
            h('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowCreateTask(false); } }, '取消'),
            h('button', { className: 'admin-btn admin-btn-primary', onClick: createTask, disabled: !createTaskForm.title.trim() }, '创建')
          )
        )
      ) : null,
      message ? h('div', { style: { position: 'fixed', bottom: 20, right: 20, padding: '10px 16px', borderRadius: 8, background: message.type === 'success' ? '#f0fdf4' : '#fef2f2', color: message.type === 'success' ? '#16a34a' : '#dc2626', border: '1px solid ' + (message.type === 'success' ? '#bbf7d0' : '#fecaca'), fontSize: 13, zIndex: 9999 } }, message.text) : null
    )
  );
}

// =======================================================================
// ProjectsPage — merged project management + document management
// =======================================================================
