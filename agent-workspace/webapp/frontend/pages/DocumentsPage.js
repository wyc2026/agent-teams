function DocumentsPage({ authFetch, currentUser }) {
  var h = React.createElement;
  var [files, setFiles] = useState([]);
  var [loading, setLoading] = useState(true);
  var [uploading, setUploading] = useState(false);
  var [searchText, setSearchText] = useState('');
  var [message, setMessage] = useState(null);
  var [showUploadModal, setShowUploadModal] = useState(false);
  var fileInputRef = useRef(null);

  var iconMap = { pdf: '📄', doc: '📄', docx: '📄', xls: '📊', xlsx: '📊', png: '🖼', jpg: '🖼', jpeg: '🖼', gif: '🖼', md: '📝', txt: '📄', py: '💻', js: '💻', json: '⚙', yaml: '⚙', yml: '⚙', csv: '📊', zip: '📦', tar: '📦', gz: '📦' };

  var getIcon = function(name) {
    var ext = name.split('.').pop().toLowerCase();
    return iconMap[ext] || '📎';
  };

  var showMsg = function(text, type) {
    setMessage({ text: text, type: type || 'info' });
    setTimeout(function() { setMessage(null); }, 2000);
  };

  var loadFiles = useCallback(async function() {
    try {
      var res = await authFetch('/api/files/common');
      var data = await res.json();
      setFiles(data.files || []);
    } catch (e) { setFiles([]); }
    setLoading(false);
  }, [authFetch]);

  useEffect(function() { loadFiles(); }, [loadFiles]);

  var handleUpload = async function(file) {
    if (!file) return;
    setUploading(true);
    var fd = new FormData();
    fd.append('file', file);
    try {
      var res = await authFetch('/api/files/common/upload', { method: 'POST', body: fd });
      if (res.ok) { showMsg('上传成功', 'success'); loadFiles(); }
      else { showMsg('上传失败', 'error'); }
    } catch (e) { showMsg('上传失败', 'error'); }
    setUploading(false);
  };

  var handleDelete = async function(fileName) {
    if (!confirm('确定删除 ' + fileName + ' ?')) return;
    try {
      var res = await authFetch('/api/files/common/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: fileName }),
      });
      if (res.ok) { showMsg('删除成功', 'success'); loadFiles(); }
      else { showMsg('删除失败', 'error'); }
    } catch (e) { showMsg('删除失败', 'error'); }
  };

  if (loading) {
    return h('div', { style: { padding: 24, color: 'var(--text-secondary)' } }, '加载中...');
  }

  var filteredFiles = files.filter(function(f) {
    if (!searchText) return true;
    return f.name.toLowerCase().indexOf(searchText.toLowerCase()) >= 0;
  });

  var formatSize = function(bytes) {
    if (bytes > 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
    if (bytes > 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return bytes + ' B';
  };

  return h('div', { style: { padding: 24, height: '100%', overflow: 'auto' } },
    h('div', { className: 'page-header' },
      h('div', null,
        h('h2', null, '我的文档'),
        h('p', { style: { fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 } }, '管理非项目文档和公共文件')
      ),
      h('span', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h('button', { className: 'create-btn', onClick: function() { setShowUploadModal(true); } }, '+ 添加文档'),
        h('span', { style: { fontSize: 13, color: 'var(--text-muted)' } }, files.length + ' 个文件')
      )
    ),
    message ? h('div', {
      style: {
        padding: '8px 12px', borderRadius: 6, fontSize: 13, marginBottom: 12,
        background: message.type === 'success' ? '#f0fdf4' : '#fef2f2',
        color: message.type === 'success' ? '#16a34a' : '#dc2626',
        border: '1px solid ' + (message.type === 'success' ? '#bbf7d0' : '#fecaca')
      }
    }, message.text) : null,
    h('input', { ref: fileInputRef, type: 'file', style: { display: 'none' }, onChange: function(e) { if (e.target.files && e.target.files[0]) { handleUpload(e.target.files[0]); e.target.value = ''; } } }),
    h('input', {
      type: 'text', placeholder: '搜索文件...', value: searchText,
      onChange: function(e) { setSearchText(e.target.value); },
      style: { padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, width: 'auto', maxWidth: 320, boxSizing: 'border-box', marginBottom: 16, background: 'var(--bg)', color: 'var(--text)' }
    }),
    filteredFiles.length === 0
      ? h('div', { style: { padding: 40, textAlign: 'center', color: 'var(--text-muted)' } }, '暂无文件')
      : h('div', { className: 'docs-grid' },
          filteredFiles.map(function(f) {
            return h('div', { key: f.name, className: 'doc-card' },
              h('span', { className: 'doc-icon' }, getIcon(f.name)),
              h('span', { className: 'doc-name' }, f.name),
              h('span', { className: 'doc-meta' }, formatSize(f.size)),
              h('span', { className: 'doc-actions' },
                h('button', { style: { fontSize: 12, padding: '2px 6px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }, onClick: function(e) { e.stopPropagation(); window.open(f.url); } }, '↓'),
                h('button', { style: { fontSize: 12, padding: '2px 6px', background: 'none', border: 'none', cursor: 'pointer', color: '#dc2626' }, onClick: function(e) { e.stopPropagation(); handleDelete(f.name); } }, '✕')
              )
            );
          })
        ),
    showUploadModal ? h('div', { className: 'modal-overlay', onClick: function() { setShowUploadModal(false); } },
      h('div', { className: 'modal-content', style: { maxWidth: 500 }, onClick: function(e) { e.stopPropagation(); } },
        h('h3', { style: { marginBottom: 16 } }, '上传文档'),
        h('div', {
          onDragEnter: function(e) { e.preventDefault(); },
          onDragOver: function(e) { e.preventDefault(); },
          onDrop: function(e) { e.preventDefault(); setShowUploadModal(false); if (e.dataTransfer.files && e.dataTransfer.files[0]) handleUpload(e.dataTransfer.files[0]); },
          onClick: function() { fileInputRef.current && fileInputRef.current.click(); },
          style: { padding: 40, textAlign: 'center', cursor: 'pointer', border: '2px dashed var(--border)', borderRadius: 8, color: 'var(--text-muted)', fontSize: 14, marginBottom: 12 }
        }, uploading ? '上传中...' : '⬇ 拖拽文件到此处上传或点击选择'),
        h('div', { style: { textAlign: 'right', marginTop: 12 } },
          h('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowUploadModal(false); } }, '关闭')
        )
      )
    ) : null
  );
}
