const { useState, useRef, useEffect, useCallback, useMemo } = React;

// ── localStorage helpers for message history ──
function saveMessages(threadId, messages) {
  try { localStorage.setItem('chat_' + threadId, JSON.stringify(messages.slice(-200))); } catch (e) {}
}
function loadMessages(threadId) {
  try { const d = localStorage.getItem('chat_' + threadId); return d ? JSON.parse(d) : []; } catch (e) { return []; }
}
function clearMessages(threadId) {
  try { localStorage.removeItem('chat_' + threadId); } catch (e) {}
}

// ── Markdown Renderer ──
function MarkdownContent({ content }) {
  const html = useMemo(() => {
    if (!content) return '';
    return DOMPurify.sanitize(marked.parse(content, { breaks: true, gfm: true }));
  }, [content]);
  useEffect(() => {
    document.querySelectorAll('.message .content pre code').forEach(function(el) { hljs.highlightElement(el); });
  }, [content]);
  return React.createElement('div', { className: 'content', dangerouslySetInnerHTML: { __html: html } });
}

// ── Reasoning Block ──
function ReasoningBlock({ content }) {
  const [open, setOpen] = useState(false);
  if (!content) return null;
  return React.createElement('div', { className: 'reasoning' },
    React.createElement('div', { className: 'reasoning-toggle', onClick: function() { setOpen(!open); } },
      open ? '▼' : '▶', ' 思考链'
    ),
    open && React.createElement('div', { className: 'reasoning-content' },
      React.createElement('div', { className: 'reasoning-label' }, 'Reasoning'),
      content
    )
  );
}

// ── Tool Message ──
function ToolMessage({ name, content }) {
  const [open, setOpen] = useState(false);
  return React.createElement('div', { className: 'tool-msg' },
    React.createElement('div', { className: 'tool-toggle', onClick: function() { setOpen(!open); } },
      open ? '▼' : '▶', ' ' + name
    ),
    open && content ? React.createElement('div', { className: 'tool-detail' }, content) : null
  );
}

// ── Chat Message ──
function ChatMessage({ msg }) {
  const isUser = msg.role === 'user';
  const isLoading = msg.role === 'loading';
  const isError = msg.role === 'error';

  const bubbleContent = msg.toolCalls ? msg.toolCalls.map(function(tc, i) {
    return React.createElement(ToolMessage, { key: i, name: tc.name, content: JSON.stringify(tc.args, null, 2) });
  }) : null;

  const hasReasoning = msg.role === 'ai' && msg.reasoning;

  return React.createElement('div', { className: 'message ' + (isUser ? 'user' : '') + (isError ? ' error' : '') },
    !isUser ? React.createElement('div', { className: 'avatar' }, 'D') : null,
    React.createElement('div', { className: 'bubble' },
      isLoading
        ? React.createElement('div', { className: 'loading-dots' },
            React.createElement('span'), React.createElement('span'), React.createElement('span')
          )
        : React.createElement(React.Fragment, null,
            hasReasoning && React.createElement(ReasoningBlock, { content: msg.reasoning }),
            bubbleContent || React.createElement(MarkdownContent, { content: msg.content })
          )
    )
  );
}

function formatFileSize(bytes) {
  if (!bytes || bytes === 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function getFileIcon(name) {
  const ext = name.split('.').pop().toLowerCase();
  const icons = { pdf: '📄', doc: '📝', docx: '📝', xls: '📊', xlsx: '📊', png: '🖼️', jpg: '🖼️', jpeg: '🖼️', gif: '🖼️', svg: '🖼️', py: '📋', js: '📋', ts: '📋', json: '📋', yaml: '📋', yml: '📋', csv: '📊', txt: '📄', md: '📄' };
  return icons[ext] || '📎';
}

// =======================================================================
// ChatApp — adapted for auth headers and embedded layout
// =======================================================================
function ChatApp({ authFetch, embedded }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState(null);
  const [threadId, setThreadId] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [pendingFiles, setPendingFiles] = useState([]);
  const msgEndRef = useRef(null);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const historyLoaded = useRef(false);
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const resizeRef = useRef(null);
  const [threadList, setThreadList] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = useRef(0);
  const [threadSidebarVisible, setThreadSidebarVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [renamingThreadId, setRenamingThreadId] = useState(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState({});

  // Local thread cache — persists to localStorage so threads survive page reloads
  var saveThreadCache = function(threads) {
    try { localStorage.setItem('thread_cache', JSON.stringify(threads.slice(-50))); } catch (e) {}
  };
  var loadThreadCache = function() {
    try { var d = localStorage.getItem('thread_cache'); return d ? JSON.parse(d) : []; } catch (e) { return []; }
  };

  const handleRenameThread = useCallback(async function(tid, e) {
    e.stopPropagation();
    var currentTitle = '';
    setThreadList(function(prev) {
      var t = prev.find(function(x) { return x.thread_id === tid; });
      currentTitle = t ? (t.title || '') : '';
      return prev;
    });
    setRenameTitle(currentTitle);
    setRenamingThreadId(tid);
    setTimeout(function() {
      var el = document.getElementById('rename-input-' + tid);
      if (el) { el.focus(); el.select(); }
    }, 50);
  }, []);

  const handleRenameSave = useCallback(async function(tid) {
    var title = renameTitle.trim();
    if (!title) { setRenamingThreadId(null); return; }
    try {
      await authFetch('/api/threads/' + tid + '/title', { method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({title: title}) });
      setThreadList(function(prev) { return prev.map(function(t) { return t.thread_id === tid ? Object.assign({}, t, {title: title}) : t; }); });
    } catch (e) {}
    setRenamingThreadId(null);
  }, [renameTitle, authFetch]);

  const handleRenameKeyDown = useCallback(function(tid, e) {
    if (e.key === 'Enter') { handleRenameSave(tid); }
    if (e.key === 'Escape') { setRenamingThreadId(null); }
  }, [handleRenameSave]);

  const loadThreadList = useCallback(async function() {
    // Merge API threads with local cache
    var cached = loadThreadCache();
    try {
      var res = await authFetch('/api/threads/history');
      if (res.ok) {
        var data = await res.json();
        var apiThreads = data.threads || [];
        // Merge: API threads first, then cached threads not in API results
        var apiIds = {};
        apiThreads.forEach(function(t) { apiIds[t.thread_id] = true; });
        var merged = apiThreads.concat(cached.filter(function(t) { return !apiIds[t.thread_id]; }));
        // Deduplicate by thread_id (keep first occurrence)
        var seen = {};
        merged = merged.filter(function(t) {
          if (seen[t.thread_id]) return false;
          seen[t.thread_id] = true;
          return true;
        });
        setThreadList(merged);
        saveThreadCache(merged);
        return;
      }
    } catch (e) {}
    // Fall back to cache
    setThreadList(cached);
  }, [authFetch]);

  // Mount effect: load thread list from cache + API + check URL hash
  useEffect(function() {
    // Load from local cache first for instant display
    var cached = loadThreadCache();
    if (cached.length > 0) { setThreadList(cached); }
    loadThreadList();  // async merge with API
    const tid = window.location.hash.replace('#', '') || null;
    if (tid) {
      setThreadId(tid);
      authFetch('/api/threads/' + tid + '/history')
        .then(function(r) { return r.json(); })
        .then(function(data) {
          if (data.messages && data.messages.length > 0) {
            var filtered = data.messages.filter(function(m) { return m.role === 'user' || m.role === 'ai'; });
            if (filtered.length > 0) {
              setMessages(filtered);
              historyLoaded.current = true;
              return;
            }
          }
          var saved = loadMessages(tid);
          if (saved.length > 0) {
            setMessages(saved);
            historyLoaded.current = true;
          }
        })
        .catch(function() {
          var saved = loadMessages(tid);
          if (saved.length > 0) {
            setMessages(saved);
            historyLoaded.current = true;
          }
        });
    }
  }, [loadThreadList, authFetch]);

  // Save messages to localStorage on each change
  useEffect(function() {
    if (threadId && messages.length > 0) {
      saveMessages(threadId, messages);
    }
  }, [messages, threadId]);

  const addMessage = useCallback(function(msg) { setMessages(function(prev) { return [...prev, msg]; }); }, []);
  const updateLastMessage = useCallback(function(updater) {
    setMessages(function(prev) { var c = [...prev]; if (c.length > 0) c[c.length - 1] = updater(c[c.length - 1]); return c; });
  }, []);

  useEffect(function() { if (msgEndRef.current) msgEndRef.current.scrollIntoView({ behavior: 'smooth' }); }, [messages]);
  useEffect(function() {
    var ta = textareaRef.current;
    if (ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; }
  }, [input]);

  // Auto-upload pending files
  useEffect(function() {
    if (pendingFiles.length > 0 && !uploading) {
      var timer = setTimeout(function() { uploadPendingFiles(); }, 500);
      return function() { clearTimeout(timer); };
    }
  }, [pendingFiles.length, uploading]);

  const handleKeyDown = function(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const pickFiles = function() { fileInputRef.current.click(); };

  const onFileChange = async function(e) {
    var files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setPendingFiles(function(prev) { return [...prev, ...files]; });
    e.target.value = '';
  };

  const removePendingFile = function(idx) {
    setPendingFiles(function(prev) { return prev.filter(function(_, i) { return i !== idx; }); });
  };

  const uploadPendingFiles = async function() {
    if (pendingFiles.length === 0) return;
    setUploading(true);
    var tid = threadId;
    if (!tid) {
      try {
        var res = await authFetch('/api/threads', { method: 'POST' });
        var d = await res.json();
        tid = d.thread_id;
        setThreadId(tid);
        window.location.hash = tid;
      } catch (e) { setUploading(false); return; }
    }
    for (var i = 0; i < pendingFiles.length; i++) {
      var file = pendingFiles[i];
      var formData = new FormData();
      formData.append('file', file);
      try {
        var res2 = await authFetch('/api/threads/' + tid + '/upload', { method: 'POST', body: formData });
        var result = await res2.json();
        if (result.success) {
          var names = (result.files || []).map(function(f) { return f.filename + (f.size ? ' (' + formatFileSize(parseInt(f.size)) + ')' : ''); }).join(', ');
          addMessage({ role: 'ai', content: '📎 已上传文件: ' + names, id: 'upload-' + Date.now() });
        }
      } catch (err) {
        addMessage({ role: 'error', content: '上传失败: ' + err.message });
      }
    }
    setPendingFiles([]);
    setUploading(false);
  };

  const handleSend = async function() {
    var text = input.trim();
    if (!text || streaming) return;

    addMessage({ role: 'user', content: text });
    setInput('');
    setStreaming(true);
    setError(null);
    addMessage({ role: 'loading', content: '' });

    try {
      var tid = threadId;
      if (!tid) {
        var res = await authFetch('/api/threads', { method: 'POST' });
        var d = await res.json();
        tid = d.thread_id;
        setThreadId(tid);
        window.location.hash = tid;
        // Add to local thread cache
        setThreadList(function(prev) {
          if (prev.some(function(t) { return t.thread_id === tid; })) return prev;
          var updated = [{ thread_id: tid, title: text.slice(0, 50) + (text.length > 50 ? '...' : ''), updated_at: new Date().toISOString() }].concat(prev);
          saveThreadCache(updated);
          return updated;
        });
      }

      var response = await authFetch('/api/runs/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, thread_id: tid }),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);

      var reader = response.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var aiContent = '';
      var reasoningContent = '';

      updateLastMessage(function() { return { role: 'ai', content: '', reasoning: '', id: Date.now() }; });

      while (true) {
        var result = await reader.read();
        if (result.done) break;

        buffer += decoder.decode(result.value, { stream: true });
        var lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (var j = 0; j < lines.length; j++) {
          var line = lines[j];
          if (!line.startsWith('data: ')) continue;
          var data;
          try { data = JSON.parse(line.slice(6)); } catch (e) { continue; }

          switch (data.type) {
            case 'reasoning':
              reasoningContent += data.content;
              updateLastMessage(function(prev) {
                if (prev.role !== 'ai') return prev;
                return { ...prev, reasoning: reasoningContent };
              });
              break;
            case 'ai':
              aiContent += data.content;
              updateLastMessage(function(prev) {
                if (prev.role !== 'ai') return prev;
                return { ...prev, content: aiContent };
              });
              break;
            case 'tool_call':
              updateLastMessage(function(prev) {
                if (prev.role === 'ai' && prev.content) return prev;
                var toolCalls = prev.toolCalls || [];
                return { ...prev, role: 'ai', content: '', toolCalls: [...toolCalls, data] };
              });
              break;
            case 'tool':
              if (data.name !== 'ask_clarification') {
                updateLastMessage(function(prev) {
                  if (prev.role === 'ai' && prev.content) return prev;
                  return { ...prev, role: 'ai', content: prev.content || '[Tool: ' + data.name + '] ' + data.content };
                });
              }
              break;
            case 'values':
              if (data.messages && data.messages.length > 0 && !historyLoaded.current && messages.length === 0) {
                var restored = data.messages.map(function(m) { return {
                  role: m.role || 'ai',
                  content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
                  toolCalls: m.tool_calls,
                  id: m.id || Date.now(),
                }; });
                if (restored.length > 1) {
                  setMessages(restored);
                  historyLoaded.current = true;
                }
              }
              break;
            case 'done':
              loadThreadList();
              // Update thread in local cache after stream completes
              if (tid) {
                setThreadList(function(prev) {
                  var exists = prev.some(function(t) { return t.thread_id === tid; });
                  if (!exists) {
                    var firstUserMsg = messages.length > 0 ? messages.find(function(m) { return m.role === 'user'; }) : null;
                    var title = firstUserMsg ? firstUserMsg.content.slice(0, 50) + (firstUserMsg.content.length > 50 ? '...' : '') : '对话...';
                    var updated = [{ thread_id: tid, title: title, updated_at: new Date().toISOString() }].concat(prev);
                    saveThreadCache(updated);
                    return updated;
                  }
                  return prev;
                });
              }
              break;
            case 'error':
              throw new Error(data.content);
          }
        }
      }
    } catch (err) {
      console.error('Stream error:', err);
      updateLastMessage(function() { return { role: 'error', content: 'Error: ' + err.message }; });
    } finally {
      setStreaming(false);
    }
  };

  const handleSuggestion = useCallback(function(text) {
    setInput(text);
  }, []);

  const handleNewChat = useCallback(async function() {
    // Save current thread to local cache before switching
    if (threadId) {
      if (messages.length > 0) {
        saveMessages(threadId, messages);
      }
      // Add current thread to local cache so it appears in sidebar
      setThreadList(function(prev) {
        var exists = prev.some(function(t) { return t.thread_id === threadId; });
        if (exists) return prev;
        var title = '';
        // Try to extract title from first user message
        if (messages.length > 0) {
          var first = messages.find(function(m) { return m.role === 'user'; });
          if (first) title = first.content.slice(0, 50) + (first.content.length > 50 ? '...' : '');
        }
        var updated = [{ thread_id: threadId, title: title, updated_at: new Date().toISOString() }].concat(prev);
        saveThreadCache(updated);
        return updated;
      });
    }
    try {
      var res = await authFetch('/api/threads', { method: 'POST' });
      var d = await res.json();
      var tid = d.thread_id;
      setThreadId(tid);
      setMessages([]);
      setInput('');
      setError(null);
      window.location.hash = tid;
      historyLoaded.current = false;
      loadThreadList();
    } catch (e) {
      setError('创建对话失败');
    }
  }, [threadId, messages, loadThreadList, authFetch]);

  const switchingRef = useRef(null);

  const switchThread = useCallback(async function(tid) {
    switchingRef.current = tid;
    if (threadId && messages.length > 0) {
      saveMessages(threadId, messages);
    }
    setMessages([]);
    setInput('');
    setError(null);
    historyLoaded.current = false;
    window.location.hash = tid;
    setThreadId(tid);
    try {
      var res = await authFetch('/api/threads/' + tid + '/history');
      var data = await res.json();
      if (switchingRef.current !== tid) return;
      if (data.messages && data.messages.length > 0) {
        var filtered = data.messages.filter(function(m) { return m.role === 'user' || m.role === 'ai'; });
        if (filtered.length > 0) {
          setMessages(filtered);
          historyLoaded.current = true;
        }
      }
    } catch (e) {}
  }, [threadId, messages, authFetch]);

  const handleDeleteThread = useCallback(async function(tid, e) {
    e.stopPropagation();
    try {
      await authFetch('/api/threads/' + tid, { method: 'DELETE' });
      setThreadList(function(prev) {
        var updated = prev.filter(function(t) { return t.thread_id !== tid; });
        saveThreadCache(updated);
        return updated;
      });
      if (threadId === tid) {
        var res = await authFetch('/api/threads', { method: 'POST' });
        var d = await res.json();
        var ntid = d.thread_id;
        setThreadId(ntid);
        setMessages([]);
        setInput('');
        setError(null);
        window.location.hash = ntid;
        historyLoaded.current = false;
        loadThreadList();
      }
    } catch (e) {}
  }, [threadId, loadThreadList, authFetch]);

  const handleDragEnter = useCallback(function(e) {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback(function(e) {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current--;
    if (dragCounter.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDragOver = useCallback(function(e) {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(function(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounter.current = 0;
    var files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      setPendingFiles(function(prev) { return [...prev, ...files]; });
    }
  }, []);

  // ── Sidebar resize logic ──
  var isResizing = useRef(false);
  var startX = useRef(0);
  var startWidth = useRef(260);

  var handleResizeMouseDown = useCallback(function(e) {
    e.preventDefault();
    e.stopPropagation();
    isResizing.current = true;
    startX.current = e.clientX;
    startWidth.current = sidebarWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [sidebarWidth]);

  useEffect(function() {
    var handleMouseMove = function(e) {
      if (!isResizing.current) return;
      var newWidth = startWidth.current + (e.clientX - startX.current);
      newWidth = Math.max(180, Math.min(500, newWidth));
      setSidebarWidth(newWidth);
    };
    var handleMouseUp = function() {
      if (!isResizing.current) return;
      isResizing.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return function() {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, []);

  // Common elements
  var outerStyle = embedded
    ? { display: 'flex', flex: '1', overflow: 'hidden', minHeight: 0 }
    : { display: 'flex', flexDirection: 'column', height: '100vh' };

  var showHistoryBanner = historyLoaded.current && threadId;

  var headerEl = null;
  if (!embedded) {
    headerEl = React.createElement('div', { className: 'header' },
      React.createElement('div', { className: 'header-logo', style: { cursor: 'pointer' } }, 'D'),
      React.createElement('div', null,
        React.createElement('h1', null, '数字分身'),
        React.createElement('div', { className: 'subtitle' }, threadId ? 'Thread: ' + threadId.slice(0, 8) + '...' : '硬件接入助手')
      ),
      error ? React.createElement('span', { style: { marginLeft: '8px', color: '#dc2626', fontSize: 12 } }, 'Connection error') : null
    );
  }

  // ── Date grouping helpers ──
  var getDateGroup = function(dateStr) {
    if (!dateStr) return '未知';
    var d = new Date(dateStr);
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    var weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);
    if (d >= today) return '今天';
    if (d >= yesterday) return '昨天';
    if (d >= weekAgo) return '本周';
    if (d.getFullYear() === now.getFullYear()) return '本月';
    return String(d.getFullYear());
  };

  var groupOrder = ['今天', '昨天', '本周', '本月'];

  var toggleGroup = function(group) {
    setCollapsedGroups(function(prev) {
      var next = Object.assign({}, prev);
      next[group] = !next[group];
      return next;
    });
  };

  var displayThreads = searchQuery
    ? threadList.filter(function(t) { return (t.title || '').toLowerCase().indexOf(searchQuery) >= 0; })
    : threadList;

  // Group threads by date, filter out unknown
  var grouped = {};
  displayThreads.forEach(function(t) {
    var g = getDateGroup(t.updated_at || t.created_at);
    if (!grouped[g]) grouped[g] = [];
    grouped[g].push(t);
  });

  var sidebarEl = !threadSidebarVisible ? null : React.createElement('div', { className: 'thread-sidebar', style: { width: sidebarWidth } },
      React.createElement('div', { className: 'sidebar-resize-handle',
        onMouseDown: handleResizeMouseDown
      }),
      React.createElement('div', { className: 'thread-sidebar-header' },
        React.createElement('h3', null, '历史会话'),
        React.createElement('span', { style: { fontSize: 12, color: 'var(--text-muted)' } }, displayThreads.length)
      ),
      React.createElement('div', { style: { padding: '8px 12px', flexShrink: 0 } },
        React.createElement('input', {
          type: 'text',
          placeholder: '搜索历史会话...',
          style: { width: '100%', padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, outline: 'none', fontFamily: 'inherit', background: 'var(--bg)', color: 'var(--text)', boxSizing: 'border-box' },
          onChange: function(e) {
            setSearchQuery(e.target.value.toLowerCase());
          }
        })
      ),
      React.createElement('div', { className: 'thread-list' },
        displayThreads.length === 0
          ? React.createElement('div', { style: { padding: '12px', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' } }, searchQuery ? '未找到匹配的会话' : '暂无对话')
          : groupOrder.map(function(g) {
              var threads = grouped[g];
              if (!threads || threads.length === 0) return null;
              var isCollapsed = collapsedGroups[g] !== false;
              return React.createElement('div', { key: g },
                React.createElement('div', {
                  style: { display: 'flex', alignItems: 'center', gap: 4, padding: '6px 12px', cursor: 'pointer', fontSize: 12, color: 'var(--text-muted)', fontWeight: 500, userSelect: 'none' },
                  onClick: function() { toggleGroup(g); }
                },
                  React.createElement('span', { style: { fontSize: 10, transition: 'transform 0.15s', transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' } }, '▼'),
                  React.createElement('span', null, g),
                  React.createElement('span', null, '(' + threads.length + ')')
                ),
                isCollapsed ? null : threads.map(function(t) {
                  var cleanTitle = t.title || '';
                  if (!cleanTitle) {
                    cleanTitle = 'Thread ' + t.thread_id.slice(0, 8) + '...';
                  } else if (cleanTitle.indexOf('<') === 0) {
                    cleanTitle = cleanTitle.replace(/<[^>]*>/g, '').trim().slice(0, 60);
                    if (!cleanTitle) cleanTitle = 'Thread ' + t.thread_id.slice(0, 8) + '...';
                  }
                  return React.createElement('div', {
                    key: t.thread_id,
                    className: 'thread-item ' + (t.thread_id === threadId ? 'active' : ''),
                    onClick: function() { switchThread(t.thread_id); }
                  },
                    React.createElement('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
                      renamingThreadId === t.thread_id
                        ? React.createElement('input', {
                            id: 'rename-input-' + t.thread_id,
                            type: 'text',
                            value: renameTitle,
                            onChange: function(e) { setRenameTitle(e.target.value); },
                            onBlur: function() { handleRenameSave(t.thread_id); },
                            onKeyDown: function(e) { handleRenameKeyDown(t.thread_id, e); },
                            style: { flex: 1, fontSize: 13, padding: '2px 6px', border: '1px solid var(--primary)', borderRadius: 4, outline: 'none', fontFamily: 'inherit', background: 'var(--bg)', color: 'var(--text)' },
                            onClick: function(e) { e.stopPropagation(); }
                          })
                        : React.createElement('div', { className: 'thread-title', style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' } }, cleanTitle),
                      React.createElement('span', {
                        style: { fontSize: 12, cursor: 'pointer', padding: '0 4px', opacity: 0.4 },
                        title: '重命名',
                        onClick: function(e) { handleRenameThread(t.thread_id, e); }
                      }, '✎'),
                      React.createElement('span', {
                        className: 'remove',
                        style: { fontSize: 14, cursor: 'pointer', padding: '0 2px', opacity: 0.5 },
                        onClick: function(e) { handleDeleteThread(t.thread_id, e); }
                      }, '×')
                    ),
                    React.createElement('div', { className: 'thread-meta' }, t.updated_at ? new Date(t.updated_at).toLocaleDateString() : '')
                  );
                })
              );
            })
      )
    );

  // Drop zone
  var dropEl = null;
  if (isDragging) {
    dropEl = React.createElement('div', {
      className: 'drop-zone dragging',
      onDragEnter: handleDragEnter,
      onDragLeave: handleDragLeave,
      onDragOver: handleDragOver,
      onDrop: handleDrop
    }, '↑ 释放以上传文件');
  }

  // Input area
  var fileChips = null;
  if (pendingFiles.length > 0) {
    fileChips = React.createElement('div', { className: 'file-chips' },
      pendingFiles.map(function(f, i) {
        return React.createElement('div', { key: i, className: 'file-chip' },
          React.createElement('span', null, getFileIcon(f.name)),
          f.name,
          React.createElement('span', { style: { fontSize: 11, color: 'var(--text-muted)' } }, formatFileSize(f.size)),
          React.createElement('span', { className: 'remove', onClick: function() { removePendingFile(i); } }, '×')
        );
      })
    );
  }

  var inputEl = React.createElement('div', { className: 'input-area' },
    fileChips,
    React.createElement('div', { className: 'input-inner' },
      React.createElement('div', { className: 'input-row' },
            React.createElement('button', { className: 'upload-btn', onClick: pickFiles, disabled: streaming, title: '上传文件' },
          React.createElement('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' },
            React.createElement('path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
            React.createElement('polyline', { points: '17 8 12 3 7 8' }),
            React.createElement('line', { x1: 12, y1: 3, x2: 12, y2: 15 })
          )
        ),
        React.createElement('textarea', {
          ref: textareaRef, value: input,
          onChange: function(e) { setInput(e.target.value); },
          onKeyDown: handleKeyDown,
          placeholder: streaming ? 'AI 正在回答...' : '输入你的问题...',
          disabled: streaming, rows: 1
        }),
        React.createElement('button', { className: 'send-btn',
          onClick: function() { handleSend(); },
          disabled: streaming || !input.trim()
        },
          streaming
            ? React.createElement('div', { className: 'loading-dots' },
                React.createElement('span'), React.createElement('span'), React.createElement('span')
              )
            : React.createElement('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' },
                React.createElement('line', { x1: 22, y1: 2, x2: 11, y2: 13 }),
                React.createElement('polygon', { points: '22 2 15 22 11 13 2 9 22 2' })
              )
        )
      )
    )
  );

  // File input
  var fileInputEl = React.createElement('input', { ref: fileInputRef, type: 'file', multiple: true, style: { display: 'none' }, onChange: onFileChange });

  if (messages.length === 0) {
    // Welcome screen
    return React.createElement('div', { style: outerStyle, onDragEnter: handleDragEnter, onDragLeave: handleDragLeave, onDragOver: handleDragOver, onDrop: handleDrop },
      headerEl,
      React.createElement('div', { className: 'main-layout' },
        sidebarEl,
        React.createElement('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 } },
          React.createElement('div', { style: { display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6, padding: '8px 20px', flexShrink: 0 } },
            React.createElement('button', { className: 'new-chat-btn', style: { margin: 0, border: '1px solid var(--border)', borderStyle: 'solid' }, onClick: handleNewChat }, '+ 新对话'),
            React.createElement('button', {
              style: { background: '#eef2ff', border: '1px solid #4f46e5', borderRadius: 6, cursor: 'pointer', color: '#4f46e5', padding: '8px 10px', display: 'flex', alignItems: 'center', fontSize: 13, lineHeight: 1 },
              onClick: function() { window.open('/cc-ui', '_blank'); },
              title: 'Claude Code'
            },
              React.createElement('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', style: { width: 14, height: 14 } },
                React.createElement('path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }),
                React.createElement('path', { d: 'M8 9h8M8 13h6' })
              )
            ),
            React.createElement('button', {
              style: { background: 'none', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', color: 'var(--text-secondary)', padding: '8px 10px', display: 'flex', alignItems: 'center', fontSize: 13, lineHeight: 1 },
              onClick: function() { setThreadSidebarVisible(function(v) { return !v; }); },
              title: threadSidebarVisible ? '隐藏历史会话' : '显示历史会话'
            },
              React.createElement('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', style: { width: 14, height: 14 } },
                threadSidebarVisible
                  ? React.createElement(React.Fragment, null,
                      React.createElement('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2, ry: 2 }),
                      React.createElement('line', { x1: 9, y1: 3, x2: 9, y2: 21 })
                    )
                  : React.createElement(React.Fragment, null,
                      React.createElement('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2, ry: 2 }),
                      React.createElement('line', { x1: 15, y1: 3, x2: 15, y2: 21 })
                    )
              )
            )
          ),
          dropEl,
          React.createElement('div', { className: 'welcome' },
            React.createElement('div', { className: 'welcome-icon' }, ''),
            React.createElement('h2', null, '我是您的数字分身'),
            React.createElement('p', null, '我是一个超级智能体，可以帮助您完成硬件嵌入、数据分析、项目管理等工作'),
            React.createElement('div', { className: 'suggestions' },
              ['帮我接入新设备', '分析协议文档', '创建新项目'].map(function(s) {
                return React.createElement('div', { key: s, className: 'suggestion', onClick: function() { handleSuggestion(s); } }, s);
              })
            )
          ),
          inputEl
        )
      ),
      fileInputEl
    );
  }

  // Chat view
  return React.createElement('div', { style: outerStyle, onDragEnter: handleDragEnter, onDragLeave: handleDragLeave, onDragOver: handleDragOver, onDrop: handleDrop },
    headerEl,
    React.createElement('div', { className: 'main-layout' },
      sidebarEl,
      React.createElement('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 } },
        React.createElement('div', { style: { display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 6, padding: '8px 20px', flexShrink: 0 } },
          React.createElement('button', { className: 'new-chat-btn', style: { margin: 0, border: '1px solid var(--border)', borderStyle: 'solid' }, onClick: handleNewChat }, '+ 新对话'),
          React.createElement('button', {
              style: { background: '#eef2ff', border: '1px solid #4f46e5', borderRadius: 6, cursor: 'pointer', color: '#4f46e5', padding: '8px 10px', display: 'flex', alignItems: 'center', fontSize: 13, lineHeight: 1 },
              onClick: function() { window.open('/cc-ui', '_blank'); },
              title: 'Claude Code'
            },
              React.createElement('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', style: { width: 14, height: 14 } },
                React.createElement('path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }),
                React.createElement('path', { d: 'M8 9h8M8 13h6' })
              )
            ),
          React.createElement('button', {
            style: { background: 'none', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer', color: 'var(--text-secondary)', padding: '8px 10px', display: 'flex', alignItems: 'center', fontSize: 13, lineHeight: 1 },
            onClick: function() { setThreadSidebarVisible(function(v) { return !v; }); },
            title: threadSidebarVisible ? '隐藏历史会话' : '显示历史会话'
          },
            React.createElement('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', style: { width: 14, height: 14 } },
              threadSidebarVisible
                ? React.createElement(React.Fragment, null,
                    React.createElement('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2, ry: 2 }),
                    React.createElement('line', { x1: 9, y1: 3, x2: 9, y2: 21 })
                  )
                : React.createElement(React.Fragment, null,
                    React.createElement('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2, ry: 2 }),
                    React.createElement('line', { x1: 15, y1: 3, x2: 15, y2: 21 })
                  )
            )
          )
        ),
        dropEl,
        React.createElement('div', { className: 'messages-container' },
          React.createElement('div', { className: 'messages-inner' },
            showHistoryBanner ? React.createElement('div', { className: 'history-banner' }, '— 历史消息 —') : null,
            messages.map(function(msg, i) { return React.createElement(ChatMessage, { key: i, msg: msg }); }),
            React.createElement('div', { ref: msgEndRef })
          )
        ),
        inputEl
      )
    ),
    fileInputEl
  );
}

// =======================================================================
// LoginPage
// =======================================================================
function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async function() {
    if (!username || !password) return;
    setLoading(true);
    setError('');
    try {
      var res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username, password: password }),
      });
      if (!res.ok) {
        var errData;
        try { errData = await res.json(); } catch (e) {}
        setError(errData && errData.message ? errData.message : '用户名或密码错误');
        setLoading(false);
        return;
      }
      var data = await res.json();
      if (data.token && data.user) {
        onLogin(data.token, data.user);
      } else {
        setError('登录响应格式无效');
        setLoading(false);
      }
    } catch (e) {
      setError('登录失败: ' + e.message);
      setLoading(false);
    }
  };

  const handleKeyDown = function(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  return React.createElement('div', { className: 'login-container' },
    React.createElement('div', { className: 'login-card' },
      React.createElement('div', { className: 'welcome-icon' }, 'D'),
      React.createElement('h2', null, 'Agent Workspace'),
      React.createElement('p', { className: 'subtitle' }, '登录后开始使用'),
      error ? React.createElement('div', { className: 'login-error' }, error) : null,
      React.createElement('div', { className: 'login-field' },
        React.createElement('input', {
          className: 'mock-input',
          type: 'text',
          placeholder: '用户名',
          value: username,
          onChange: function(e) { setUsername(e.target.value); },
          onKeyDown: handleKeyDown
        })
      ),
      React.createElement('div', { className: 'login-field' },
        React.createElement('input', {
          className: 'mock-input',
          type: 'password',
          placeholder: '密码',
          value: password,
          onChange: function(e) { setPassword(e.target.value); },
          onKeyDown: handleKeyDown
        })
      ),
      React.createElement('div', { style: { marginTop: '24px' } },
        React.createElement('button', { className: 'login-btn',
          onClick: handleSubmit,
          disabled: loading || !username || !password
        }, loading ? '登录中...' : '登 录')
      )
    )
  );
}

// =======================================================================
// ChangePasswordDialog
// =======================================================================
function ChangePasswordDialog({ authFetch, onClose }) {
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async function() {
    if (!oldPw || !newPw || !confirmPw) { setError('请填写所有字段'); return; }
    if (newPw !== confirmPw) { setError('两次密码输入不一致'); return; }
    if (newPw.length < 6) { setError('密码长度至少6位'); return; }
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      var res = await authFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old_password: oldPw, new_password: newPw }),
      });
      if (!res.ok) {
        var d;
        try { d = await res.json(); } catch (e) {}
        setError((d && (d.detail || d.message)) || '修改失败');
        setLoading(false);
        return;
      }
      setSuccess('密码修改成功');
      setLoading(false);
      setTimeout(function() { onClose(); }, 1500);
    } catch (e) {
      setError('修改失败: ' + e.message);
      setLoading(false);
    }
  };

  return React.createElement('div', { className: 'modal-overlay', onClick: onClose },
    React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
      React.createElement('h3', null, '修改密码'),
      error ? React.createElement('div', { className: 'login-error' }, error) : null,
      success ? React.createElement('div', { style: { color: '#16a34a', fontSize: 13, marginBottom: 16 } }, success) : null,
      React.createElement('div', { className: 'admin-form-group' },
        React.createElement('label', { className: 'admin-form-label' }, '当前密码'),
        React.createElement('input', { className: 'admin-form-input', type: 'password', value: oldPw, onChange: function(e) { setOldPw(e.target.value); }, placeholder: '输入当前密码' })
      ),
      React.createElement('div', { className: 'admin-form-group' },
        React.createElement('label', { className: 'admin-form-label' }, '新密码'),
        React.createElement('input', { className: 'admin-form-input', type: 'password', value: newPw, onChange: function(e) { setNewPw(e.target.value); }, placeholder: '输入新密码' })
      ),
      React.createElement('div', { className: 'admin-form-group' },
        React.createElement('label', { className: 'admin-form-label' }, '确认新密码'),
        React.createElement('input', { className: 'admin-form-input', type: 'password', value: confirmPw, onChange: function(e) { setConfirmPw(e.target.value); }, placeholder: '再次输入新密码' })
      ),
      React.createElement('div', { className: 'modal-actions' },
        React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: onClose }, '取消'),
        React.createElement('button', { className: 'admin-btn admin-btn-primary', onClick: handleSubmit, disabled: loading },
          loading ? '提交中...' : '确认修改'
        )
      )
    )
  );
}

// =======================================================================
// AdminUsers
// =======================================================================


function Icon({ name, size }) {
  var s = size || 16;
  var paths = {
    chat: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' })
    ),
    tasks: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M22 11.08V12a10 10 0 1 1-5.93-9.14' }),
      React.createElement('polyline', { points: '22 4 12 14.01 9 11.01' })
    ),
    projects: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' })
    ),
    workrecords: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
      React.createElement('polyline', { points: '14 2 14 8 20 8' }),
      React.createElement('line', { x1: 16, y1: 13, x2: 8, y2: 13 }),
      React.createElement('line', { x1: 16, y1: 17, x2: 8, y2: 17 })
    ),
    files: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z' })
    ),
    link: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' }),
      React.createElement('path', { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' })
    ),
    skills: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z' })
    ),
    documents: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
      React.createElement('polyline', { points: '14 2 14 8 20 8' }),
      React.createElement('line', { x1: 16, y1: 13, x2: 8, y2: 13 }),
      React.createElement('line', { x1: 16, y1: 17, x2: 8, y2: 17 }),
      React.createElement('polyline', { points: '10 13 12 15 15 12' })
    ),
    tools: React.createElement(React.Fragment, null,
      React.createElement('circle', { cx: 12, cy: 12, r: 3 }),
      React.createElement('path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z' })
    ),
    'claude-code': React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z' })
    ),
    mcp: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' }),
      React.createElement('path', { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' })
    ),
    'admin-users': React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' }),
      React.createElement('circle', { cx: 12, cy: 7, r: 4 })
    ),
    'admin-roles': React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' })
    ),
    user: React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' }),
      React.createElement('circle', { cx: 12, cy: 7, r: 4 })
    ),
    lock: React.createElement(React.Fragment, null,
      React.createElement('rect', { x: 3, y: 11, width: 18, height: 11, rx: 2, ry: 2 }),
      React.createElement('path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' })
    ),
    'log-out': React.createElement(React.Fragment, null,
      React.createElement('path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }),
      React.createElement('polyline', { points: '16 17 21 12 16 7' }),
      React.createElement('line', { x1: 21, y1: 12, x2: 9, y2: 12 })
    ),
  };
  var p = paths[name] || null;
  if (!p) return null;

  // claude-code uses the official Claude sparkle logo (fill-based),
  // not a Feather-style outline. Render it with fill + accent color.
  if (name === 'claude-code') {
    return React.createElement('svg', {
      viewBox: '0 0 24 24',
      fill: 'currentColor',
      stroke: 'none',
      style: { width: s, height: s, verticalAlign: 'middle', color: '#D97757' }
    }, p);
  }

  return React.createElement('svg', {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    style: { width: s, height: s, verticalAlign: 'middle' }
  }, p);
}

function WorkspacePage({ authFetch, currentUser }) {
  var h = React.createElement;
  var [projects, setProjects] = useState([]);
  var [selectedProjectId, setSelectedProjectId] = useState(null);
  var [fileTree, setFileTree] = useState(null);
  var [commonFiles, setCommonFiles] = useState([]);
  var [view, setView] = useState('projects');
  var [loading, setLoading] = useState(true);
  var [uploading, setUploading] = useState(false);
  var [dataSources, setDataSources] = useState([]);
  var [showDsModal, setShowDsModal] = useState(false);
  var [dsForm, setDsForm] = useState({ name: '', url: '', description: '' });
  var [showMoveModal, setShowMoveModal] = useState(false);
  var [moveSource, setMoveSource] = useState(null);
  var [showDirModal, setShowDirModal] = useState(false);
  var [dirForm, setDirForm] = useState({ name: '', parent: '' });
  var [message, setMessage] = useState(null);
  var [dragover, setDragover] = useState(false);
  var dragCnt = useRef(0);
  var fileInputRef = useRef(null);
  var [uploadProjectId, setUploadProjectId] = useState(null);
  var cardFileInputRef = useRef(null);
  var [projectFileCounts, setProjectFileCounts] = useState({});

  var getProjectTypeLabel = function(t) {
    return t === 'hardware' ? '硬件接入' : t === 'market_analysis' ? '市场分析' : '自定义';
  };
  var getProjectTypeClass = function(t) {
    return t === 'hardware' ? 'project-type-hardware' : t === 'market_analysis' ? 'project-type-market_analysis' : 'project-type-custom';
  };

  // Load projects
  var loadProjects = useCallback(function() {
    setLoading(true);
    authFetch('/api/projects').then(function(r) { return r.json(); }).then(function(data) {
      setProjects(data.projects || []);
      setLoading(false);
    }).catch(function() { setLoading(false); });
  }, [authFetch]);
  useEffect(function() { loadProjects(); }, [loadProjects]);

  // Load file tree when project selected
  useEffect(function() {
    if (!selectedProjectId) { setFileTree(null); return; }
    authFetch('/api/files/projects/' + selectedProjectId + '/tree').then(function(r) { return r.json(); }).then(function(data) {
      setFileTree(data.tree || []);
    }).catch(function() { setFileTree([]); });
    authFetch('/api/projects/' + selectedProjectId + '/data-sources').then(function(r) { return r.json(); }).then(function(data) {
      setDataSources(data.sources || []);
    }).catch(function() { setDataSources([]); });
  }, [selectedProjectId, authFetch]);

  // Load common files
  var loadCommon = useCallback(function() {
    authFetch('/api/files/common').then(function(r) { return r.json(); }).then(function(data) {
      setCommonFiles(data.files || []);
    }).catch(function() {});
  }, [authFetch]);

  var showMsg = function(text, type) {
    setMessage({ text: text, type: type || 'info' });
    setTimeout(function() { setMessage(null); }, 2000);
  };

  // Upload file to a project from the card list
  var handleCardUpload = function(pid) {
    setUploadProjectId(pid);
    setTimeout(function() { cardFileInputRef.current && cardFileInputRef.current.click(); }, 50);
  };

  var doCardUpload = function(e) {
    var files = e.target.files;
    if (!files || !files.length || !uploadProjectId) return;
    var pid = uploadProjectId;
    var fd = new FormData();
    fd.append('file', files[0]);
    authFetch('/api/files/projects/' + pid + '/upload', { method: 'POST', body: fd }).then(function(r) {
      return r.json();
    }).then(function() {
      showMsg('上传成功', 'success');
      setUploadProjectId(null);
    }).catch(function() {
      showMsg('上传失败', 'error');
      setUploadProjectId(null);
    });
    e.target.value = '';
  };

  // Download all project files as zip
  var downloadProjectFiles = function(pid, e) {
    if (e) e.stopPropagation();
    window.open('/api/files/projects/' + pid + '/download');
  };

  // File tree recursive render
  var renderTree = function(nodes) {
    if (!nodes || nodes.length === 0) return null;
    var items = [];
    nodes.forEach(function(node) {
      if (node.type === 'directory') {
        var isOpen = true;
        items.push(h('div', { key: node.path, className: 'file-tree-node' },
          h('span', { className: 'toggle' }, isOpen ? '▾' : '▸'),
          h('span', { className: 'file-icon' }, '📁'),
          h('span', { className: 'file-name' }, node.name)
        ));
        if (isOpen && node.children) {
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
            h('button', { onClick: function(e) { e.stopPropagation(); window.open('/api/workspace/files/' + selectedProjectId + '/files/' + node.path); }, style: { fontSize: 12 } }, '↓'),
            h('button', { className: 'danger', onClick: function(e) { e.stopPropagation(); if (confirm('确定删除 ' + node.name + ' ?')) { authFetch('/api/files/projects/' + selectedProjectId + '/files/' + node.path, { method: 'DELETE' }).then(function(r) { return r.json(); }).then(function() { authFetch('/api/files/projects/' + selectedProjectId + '/tree').then(function(r) { return r.json(); }).then(function(d) { setFileTree(d.tree || []); }); }); } } }, '✕'),
          )
        ));
      }
    });
    return items;
  };

  // Upload handler
  var handleUpload = function(files, directory) {
    if (!files || files.length === 0) return;
    setUploading(true);
    var pid = selectedProjectId;
    if (!pid) {
      // Upload to common space
      var fd = new FormData();
      fd.append('file', files[0]);
      authFetch('/api/files/common/upload', { method: 'POST', body: fd }).then(function(r) {
        if (r.ok) { showMsg('文件已上传', 'success'); loadCommon(); }
        else { showMsg('上传失败', 'error'); }
        setUploading(false);
      }).catch(function() { setUploading(false); showMsg('上传失败', 'error'); });
      return;
    }
    var fd2 = new FormData();
    fd2.append('file', files[0]);
    if (directory) fd2.append('directory', directory);
    authFetch('/api/files/projects/' + pid + '/upload', { method: 'POST', body: fd2 }).then(function(r) {
      if (r.ok) { showMsg('文件已上传', 'success'); return authFetch('/api/files/projects/' + pid + '/tree'); }
      else { showMsg('上传失败', 'error'); return null; }
    }).then(function(resp) {
      if (resp) { resp.json().then(function(data) { setFileTree(data.tree || []); }); }
      setUploading(false);
    }).catch(function() { setUploading(false); showMsg('上传失败', 'error'); });
  };

  // Drag & drop
  var onDragEnter = function(e) {
    e.preventDefault(); dragCnt.current++;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) setDragover(true);
  };
  var onDragLeave = function(e) {
    e.preventDefault(); dragCnt.current--;
    if (dragCnt.current === 0) setDragover(false);
  };
  var onDragOver = function(e) { e.preventDefault(); };
  var onDrop = function(e) {
    e.preventDefault(); setDragover(false); dragCnt.current = 0;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleUpload(e.dataTransfer.files, '');
    }
  };

  // Format file size
  var fmtSize = function(bytes) {
    if (!bytes) return '';
    return bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : bytes > 1024 ? (bytes / 1024).toFixed(1) + ' KB' : bytes + ' B';
  };

  // Get count of files in project
  var countFiles = function(tree) {
    if (!tree) return 0;
    var cnt = 0;
    tree.forEach(function(n) {
      if (n.type === 'file') cnt++;
      if (n.children) cnt += countFiles(n.children);
    });
    return cnt;
  };

  // ── Project list view ──
  var renderProjectListView = function() {
    return h('div', { className: 'workspace-page' },
      h('div', { className: 'page-header' },
        h('h2', null, '文档中心'),
        h('span', { style: { fontSize: 13, color: 'var(--text-muted)' } }, projects.length + ' 个项目')
      ),
      h('div', { className: 'workspace-toolbar' },
        h('button', { onClick: function() { setView('common'); loadCommon(); } }, '📂 公共空间')
      ),
      loading ? h('div', { style: { textAlign: 'center', padding: '40px', color: 'var(--text-muted)' } }, '加载中...')
      : projects.length === 0 ? h('div', { style: { textAlign: 'center', padding: '40px', color: 'var(--text-muted)' } }, '暂无项目，请先在「我的项目」中创建项目')
      : h('div', { className: 'project-files-grid' },
        projects.map(function(p) {
          return h('div', { key: p.id, className: 'project-files-card', onClick: function() { setSelectedProjectId(p.id); setView('project'); } },
            h('div', { className: 'pfc-header' },
              h('span', { className: 'pfc-title' }, p.title),
              h('span', { className: 'project-type-badge ' + getProjectTypeClass(p.project_type) }, getProjectTypeLabel(p.project_type))
            ),
            h('div', { className: 'pfc-meta' }, (p.description || '').substring(0, 60)),
            h('div', { className: 'pfc-stats' },
              h('span', null, '📁 ' + (p.task_counts ? Object.values(p.task_counts).reduce(function(a, b) { return a + b; }, 0) : 0) + ' 任务')
            ),
            h('div', { className: 'pfc-actions' },
              h('button', { className: 'pfc-action-btn', title: '上传文件', onClick: function(e) { e.stopPropagation(); handleCardUpload(p.id); } }, '上传'),
              h('button', { className: 'pfc-action-btn', title: '下载全部', onClick: function(e) { downloadProjectFiles(p.id, e); } }, '下载')
            )
          );
        })
      ),
      // Hidden file input for card uploads
      h('input', { ref: cardFileInputRef, type: 'file', style: { display: 'none' }, onChange: doCardUpload }),
      message ? h('div', { style: { position: 'fixed', bottom: 20, right: 20, padding: '10px 16px', borderRadius: 8, background: message.type === 'success' ? '#f0fdf4' : '#fef2f2', color: message.type === 'success' ? '#16a34a' : '#dc2626', border: '1px solid ' + (message.type === 'success' ? '#bbf7d0' : '#fecaca'), fontSize: 13, zIndex: 9999 } }, message.text) : null
    );
  };

  // ── Project detail / file tree view ──
  var renderProjectFileView = function() {
    var project = projects.find(function(p) { return p.id === selectedProjectId; });
    var fileCount = countFiles(fileTree);
    return h('div', { className: 'workspace-page' },
      h('div', { className: 'workspace-back-btn', onClick: function() { setSelectedProjectId(null); setView('projects'); setFileTree(null); } },
        '← 返回项目列表'
      ),
      h('div', { className: 'page-header', style: { marginBottom: 4 } },
        h('h2', null,
          project ? project.title : '项目',
          project ? h('span', { className: 'project-type-badge ' + getProjectTypeClass(project.project_type) }, getProjectTypeLabel(project.project_type)) : null
        ),
        h('span', { style: { fontSize: 13, color: 'var(--text-muted)' } }, fileCount + ' 个文件')
      ),
      // Toolbar
      h('div', { className: 'workspace-toolbar' },
        h('button', { onClick: function() { fileInputRef.current && fileInputRef.current.click(); } }, '⬆ 上传文件'),
        h('button', { onClick: function() { setShowDirModal(true); } }, '📁 新建目录'),
        h('button', { onClick: function() { setShowDsModal(true); } }, '🔗 数据源'),
        h('input', { ref: fileInputRef, type: 'file', style: { display: 'none' }, onChange: function(e) { if (e.target.files && e.target.files[0]) { handleUpload(e.target.files, ''); e.target.value = ''; } } })
      ),
      // Upload zone
      h('div', {
        className: 'file-upload-zone' + (dragover ? ' dragover' : ''),
        onDragEnter: onDragEnter, onDragLeave: onDragLeave, onDragOver: onDragOver, onDrop: onDrop,
        onClick: function() { fileInputRef.current && fileInputRef.current.click(); }
      }, uploading ? '上传中...' : (dragover ? '⬇ 释放上传' : '⬇ 拖拽文件到此处上传或点击选择')),
      // File tree
      h('div', { className: 'file-tree' },
        fileTree && fileTree.length > 0 ? renderTree(fileTree)
          : h('div', { style: { padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 } }, '暂无文件')
      ),
      // Data sources section
      h('div', { className: 'docs-section', style: { marginTop: 24 } },
        h('div', { className: 'docs-section-title' }, '🔗 外部数据源 (' + dataSources.length + ')'),
        dataSources.length === 0 ? h('div', { style: { fontSize: 12, color: 'var(--text-muted)', padding: '8px 0' } }, '暂无数据源')
        : dataSources.map(function(ds) {
          return h('div', { key: ds.id, className: 'data-source-item' },
            h('span', { className: 'ds-name' }, ds.name),
            h('span', { className: 'ds-url' }, ds.url),
            h('span', { className: 'ds-delete', onClick: function() { authFetch('/api/projects/data-sources/' + ds.id, { method: 'DELETE' }).then(function() { return authFetch('/api/projects/' + selectedProjectId + '/data-sources'); }).then(function(r) { return r.json(); }).then(function(d) { setDataSources(d.sources || []); }); } }, '✖')
          );
        })
      ),
      message ? h('div', { style: { position: 'fixed', bottom: 20, right: 20, padding: '10px 16px', borderRadius: 8, background: message.type === 'success' ? '#f0fdf4' : '#fef2f2', color: message.type === 'success' ? '#16a34a' : '#dc2626', border: '1px solid ' + (message.type === 'success' ? '#bbf7d0' : '#fecaca'), fontSize: 13, zIndex: 9999 } }, message.text) : null,
      // Data source modal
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
              authFetch('/api/projects/' + selectedProjectId + '/data-sources', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(dsForm),
              }).then(function(r) {
                if (r.ok) {
                  showMsg('数据源已添加', 'success');
                  setDsForm({ name: '', url: '', description: '' });
                  setShowDsModal(false);
                  return authFetch('/api/projects/' + selectedProjectId + '/data-sources');
                }
              }).then(function(r) { if (r) { r.json().then(function(d) { setDataSources(d.sources || []); }); } });
            } }, '添加')
          )
        )
      ) : null,
      // New directory modal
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
              authFetch('/api/files/directories', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ project_id: selectedProjectId, name: dirForm.name, parent: dirForm.parent }),
              }).then(function(r) {
                if (r.ok) {
                  showMsg('目录已创建', 'success');
                  setShowDirModal(false);
                  setDirForm({ name: '', parent: '' });
                  return authFetch('/api/files/projects/' + selectedProjectId + '/tree');
                }
              }).then(function(r) { if (r) { r.json().then(function(d) { setFileTree(d.tree || []); }); } });
            } }, '创建')
          )
        )
      ) : null
    );
  };

  // ── Common space view ──
  var renderCommonView = function() {
    return h('div', { className: 'workspace-page' },
      h('div', { className: 'workspace-back-btn', onClick: function() { setView('projects'); } },
        '← 返回'
      ),
      h('div', { className: 'page-header' },
        h('h2', null, '📂 公共空间'),
        h('span', { style: { fontSize: 13, color: 'var(--text-muted)' } }, commonFiles.length + ' 个文件')
      ),
      h('div', { className: 'file-upload-zone', onClick: function() { fileInputRef.current && fileInputRef.current.click(); } },
        '⬇ 上传文件到公共空间'
      ),
      h('input', { ref: fileInputRef, type: 'file', style: { display: 'none' }, onChange: function(e) { if (e.target.files && e.target.files[0]) { handleUpload(e.target.files); e.target.value = ''; } } }),
      commonFiles.length === 0 ? h('div', { style: { padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 } }, '暂无文件')
      : h('div', { className: 'docs-grid' },
        commonFiles.map(function(f) {
          return h('div', { key: f.name, className: 'doc-card' },
            h('span', { className: 'doc-icon' }, '📄'),
            h('span', { className: 'doc-name' }, f.name),
            h('span', { className: 'doc-meta' }, fmtSize(f.size))
          );
        })
      ),
      message ? h('div', { style: { position: 'fixed', bottom: 20, right: 20, padding: '10px 16px', borderRadius: 8, background: message.type === 'success' ? '#f0fdf4' : '#fef2f2', color: message.type === 'success' ? '#16a34a' : '#dc2626', border: '1px solid ' + (message.type === 'success' ? '#bbf7d0' : '#fecaca'), fontSize: 13, zIndex: 9999 } }, message.text) : null
    );
  };

  if (view === 'common') return renderCommonView();
  if (view === 'project') return renderProjectFileView();
  return renderProjectListView();
}

// =======================================================================
// ClaudeCodePage — Unified management of Claude Code extension tools
// =======================================================================
function ClaudeCodePage({ authFetch, currentUser }) {
  var h = React.createElement;
  var [extensions, setExtensions] = useState([]);
  var [loading, setLoading] = useState(true);
  var [bridgeStatus, setBridgeStatus] = useState(null);
  var [bridgeError, setBridgeError] = useState(null);
  var [bridgeActing, setBridgeActing] = useState(false);
  var [ccConnectStatus, setCcConnectStatus] = useState(null);
  var [ccConnectError, setCcConnectError] = useState(null);
  var [ccConnectActing, setCcConnectActing] = useState(false);

  // Fetch bridge status from backend
  var fetchBridgeStatus = useCallback(function() {
    authFetch('/api/extensions/cc-feishu-bridge/status')
      .then(function(r) { return r.json(); })
      .then(function(data) { setBridgeStatus(data); setBridgeError(null); })
      .catch(function(err) { setBridgeError(err.message); });
  }, [authFetch]);

  // Fetch cc-connect status from backend
  var fetchCcConnectStatus = useCallback(function() {
    authFetch('/api/extensions/cc-connect/status')
      .then(function(r) { return r.json(); })
      .then(function(data) { setCcConnectStatus(data); setCcConnectError(null); })
      .catch(function(err) { setCcConnectError(err.message); });
  }, [authFetch]);

  useEffect(function() {
    fetchBridgeStatus();
    fetchCcConnectStatus();
    setLoading(false);
  }, [fetchBridgeStatus, fetchCcConnectStatus]);

  // Poll bridge + cc-connect status every 10s when page is visible
  useEffect(function() {
    var interval = setInterval(function() {
      if (document.hidden) return;
      fetchBridgeStatus();
      fetchCcConnectStatus();
    }, 10000);
    return function() { clearInterval(interval); };
  }, [fetchBridgeStatus, fetchCcConnectStatus]);

  var bridgeAction = useCallback(function(action) {
    setBridgeActing(true);
    setBridgeError(null);
    authFetch('/api/extensions/cc-feishu-bridge/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: action }),
    })
      .then(function(r) {
        if (!r.ok) return r.json().then(function(d) { throw new Error(d.detail || '操作失败'); });
        return r.json();
      })
      .then(function(data) {
        fetchBridgeStatus(); // Refresh status
      })
      .catch(function(err) { setBridgeError(err.message); })
      .finally(function() { setBridgeActing(false); });
  }, [authFetch, fetchBridgeStatus]);

  var ccConnectAction = useCallback(function(action) {
    setCcConnectActing(true);
    setCcConnectError(null);
    authFetch('/api/extensions/cc-connect/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: action }),
    })
      .then(function(r) {
        if (!r.ok) return r.json().then(function(d) { throw new Error(d.detail || '操作失败'); });
        return r.json();
      })
      .then(function(data) {
        fetchCcConnectStatus();
      })
      .catch(function(err) { setCcConnectError(err.message); })
      .finally(function() { setCcConnectActing(false); });
  }, [authFetch, fetchCcConnectStatus]);

  // Static tool definitions (always shown)
  var staticTools = [
    {
      id: 'cc-webui',
      title: 'Claude Code Web UI',
      description: '浏览器中的 Claude Code 对话界面，支持流式输出、文件上传、会话历史。',
      icon: '🌐',
      status: 'ready',
      url: '/cc-ui/',
      tags: ['内置'],
      actions: [{ label: '打开', primary: true, onClick: function(t) { window.open(t.url, '_blank'); } }],
    },
    {
      id: 'cc-connect',
      title: 'CC-Connect',
      description: '将飞书、钉钉、企业微信、Telegram、Slack 等消息平台桥接到 Claude Code / Codex 等 AI 编程代理，通过聊天界面远程操控。',
      icon: '🔗',
      status: ccConnectStatus ? (ccConnectStatus.installed ? 'ready' : 'uninstalled') : 'loading',
      tags: ccConnectStatus && ccConnectStatus.running ? ['运行中', 'Python 服务'] : ['已停止', 'Python 服务'],
      actions: [],
    },
  ];

  var bridgeTool = {
    id: 'cc-feishu-bridge',
    title: '飞书桥接 (Feishu Bridge)',
    description: '将飞书/Lark 消息桥接到本地 Claude Code CLI，在聊天中直接调用 Claude。',
    icon: '💬',
    status: bridgeStatus ? (bridgeStatus.installed ? 'ready' : 'uninstalled') : 'loading',
    tags: bridgeStatus && bridgeStatus.running ? ['运行中', '外部工具'] : ['已停止', '外部工具'],
    actions: [],
  };

  // Build bridge actions based on status
  if (bridgeStatus) {
    if (!bridgeStatus.installed) {
      bridgeTool.actions.push({
        label: '安装指南',
        primary: true,
        onClick: function() { window.open('https://github.com/anthropics/claude-code/issues', '_blank'); },
      });
    } else if (bridgeStatus.running) {
      bridgeTool.actions.push({
        label: '⏹ 停止',
        primary: false,
        loading: bridgeActing,
        onClick: function() { bridgeAction('stop'); },
      });
      bridgeTool.actions.push({
        label: '查看状态',
        primary: false,
        onClick: function() { fetchBridgeStatus(); },
      });
    } else {
      bridgeTool.actions.push({
        label: '▶ 启动守护进程',
        primary: true,
        loading: bridgeActing,
        onClick: function() { bridgeAction('start'); },
      });
      bridgeTool.actions.push({
        label: '查看文档',
        primary: false,
        onClick: function() { window.open('/docs/cc-feishu-bridge-集成文档.md', '_blank'); },
      });
    }
  }

  var ccConnectTool = {
    id: 'cc-connect',
    title: 'CC-Connect',
    description: '将飞书、钉钉、企业微信、Telegram、Slack 等消息平台桥接到 Claude Code / Codex 等 AI 编程代理，通过聊天界面远程操控。',
    icon: '🔗',
    status: ccConnectStatus ? (ccConnectStatus.installed ? 'ready' : 'uninstalled') : 'loading',
    tags: ccConnectStatus && ccConnectStatus.running ? ['运行中', 'Python 服务'] : ['已停止', 'Python 服务'],
    actions: [],
  };

  // Build cc-connect actions based on status
  if (ccConnectStatus) {
    if (!ccConnectStatus.installed) {
      ccConnectTool.actions.push({
        label: '安装指南',
        primary: true,
        onClick: function() { window.open('/extensions/cc-connect/SKILL.md', '_blank'); },
      });
    } else if (ccConnectStatus.running) {
      ccConnectTool.actions.push({
        label: '⏹ 停止',
        primary: false,
        loading: ccConnectActing,
        onClick: function() { ccConnectAction('stop'); },
      });
      ccConnectTool.actions.push({
        label: '查看状态',
        primary: false,
        onClick: function() { fetchCcConnectStatus(); },
      });
    } else {
      ccConnectTool.actions.push({
        label: '▶ 启动服务',
        primary: true,
        loading: ccConnectActing,
        onClick: function() { ccConnectAction('start'); },
      });
      ccConnectTool.actions.push({
        label: '查看配置',
        primary: false,
        onClick: function() { window.open('/extensions/cc-connect/config.example.toml', '_blank'); },
      });
    }
  }

  // Merge static tools with live bridge data
  var allTools = [staticTools[0], bridgeTool, ccConnectTool];

  var toolCards = allTools.map(function(tool) {
    var statusColor = '#9ca3af';
    if (tool.id === 'cc-feishu-bridge') {
      if (tool.status === 'ready' && bridgeStatus && bridgeStatus.running) statusColor = '#059669';
      else if (tool.status === 'ready' && bridgeStatus && bridgeStatus.installed) statusColor = '#d97706';
      else if (tool.status === 'uninstalled') statusColor = '#dc2626';
      else statusColor = '#9ca3af';
    } else if (tool.id === 'cc-connect') {
      if (tool.status === 'ready' && ccConnectStatus && ccConnectStatus.running) statusColor = '#059669';
      else if (tool.status === 'ready' && ccConnectStatus && ccConnectStatus.installed) statusColor = '#d97706';
      else if (tool.status === 'uninstalled') statusColor = '#dc2626';
      else statusColor = '#9ca3af';
    } else if (tool.status === 'ready') {
      statusColor = '#059669';
    } else {
      statusColor = '#9ca3af';
    }

    var statusBg = function() {
      if (tool.id === 'cc-feishu-bridge') {
        if (bridgeStatus && bridgeStatus.running) return '#ecfdf5';
        if (bridgeStatus && bridgeStatus.installed) return '#fef3c7';
        if (bridgeStatus && !bridgeStatus.installed) return '#fef2f2';
        return '#f3f4f6';
      }
      if (tool.id === 'cc-connect') {
        if (ccConnectStatus && ccConnectStatus.running) return '#ecfdf5';
        if (ccConnectStatus && ccConnectStatus.installed) return '#fef3c7';
        if (ccConnectStatus && !ccConnectStatus.installed) return '#fef2f2';
        return '#f3f4f6';
      }
      return tool.status === 'ready' ? '#ecfdf5' : '#f3f4f6';
    };

    var statusLabel = function() {
      if (tool.id === 'cc-feishu-bridge') {
        if (bridgeStatus && bridgeStatus.running) return '运行中';
        if (bridgeStatus && bridgeStatus.installed) return '已安装';
        if (bridgeStatus && !bridgeStatus.installed) return '未安装';
        return '检测中...';
      }
      if (tool.id === 'cc-connect') {
        if (ccConnectStatus && ccConnectStatus.running) return '运行中';
        if (ccConnectStatus && ccConnectStatus.installed) return '已安装';
        if (ccConnectStatus && !ccConnectStatus.installed) return '未安装';
        return '检测中...';
      }
      return tool.status === 'ready' ? '就绪' : '计划中';
    };

    // Subtitle with cli path for bridge
    var subtitleEl = null;
    if (tool.id === 'cc-feishu-bridge' && bridgeStatus) {
      var subParts = ['扩展目录: cc-extensions/cc-feishu-bridge'];
      if (bridgeStatus.cli_path) subParts.push('CLI: ' + bridgeStatus.cli_path);
      subtitleEl = h('div', { style: { fontSize: 11, color: 'var(--text-muted)', marginTop: 6 } }, subParts.join(' · '));
    }
    if (tool.id === 'cc-connect' && ccConnectStatus) {
      var ccParts = ['扩展目录: cc-extensions/cc-connect'];
      if (ccConnectStatus.installed) ccParts.push('状态: ' + (ccConnectStatus.running ? '运行中' : '已停止'));
      subtitleEl = h('div', { style: { fontSize: 11, color: 'var(--text-muted)', marginTop: 6 } }, ccParts.join(' · '));
    }

    return h('div', { key: tool.id, className: 'claude-code-card', style: {
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: '10px',
      padding: '20px',
      transition: 'box-shadow 0.15s',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
    } },
      h('div', { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' } },
        h('div', null,
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { fontSize: 20, lineHeight: 1 } }, tool.icon),
            h('h3', { style: { fontSize: 15, fontWeight: 600, margin: 0 } }, tool.title)
          ),
          h('div', { style: { display: 'flex', gap: 6, marginTop: 8 } },
            (tool.tags || []).map(function(tag) {
              return h('span', {
                key: tag,
                style: {
                  fontSize: 11, padding: '2px 8px', borderRadius: 10,
                  background: statusBg(),
                  color: statusColor, fontWeight: 500,
                }
              }, tag);
            })
          ),
          subtitleEl
        ),
        h('span', {
          style: {
            fontSize: 11, padding: '3px 10px', borderRadius: 12,
            background: statusBg(),
            color: statusColor, fontWeight: 600, whiteSpace: 'nowrap',
          }
        }, statusLabel())
      ),
      h('p', { style: { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 } }, tool.description),
      (bridgeError && tool.id === 'cc-feishu-bridge')
        ? h('div', { style: { fontSize: 12, color: '#dc2626', background: '#fef2f2', padding: '6px 10px', borderRadius: 6 } }, bridgeError)
        : (ccConnectError && tool.id === 'cc-connect')
        ? h('div', { style: { fontSize: 12, color: '#dc2626', background: '#fef2f2', padding: '6px 10px', borderRadius: 6 } }, ccConnectError)
        : null,
      h('div', { style: { display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 4 } },
        tool.actions.map(function(action, i) {
          var isPrimary = action.primary;
          return h('button', {
            key: i,
            className: isPrimary ? 'admin-btn admin-btn-primary' : 'admin-btn admin-btn-secondary',
            style: { fontSize: 13, padding: '7px 14px', opacity: action.disabled ? 0.6 : undefined },
            disabled: action.disabled || action.loading,
            onClick: function() { if (action.onClick) action.onClick(tool); },
          }, action.loading ? '操作中...' : action.label);
        })
      )
    );
  });

  return h('div', { className: 'claude-code-page', style: { padding: 24, height: '100%', overflowY: 'auto' } },
    h('div', { className: 'page-header' },
      h('div', null,
        h('h2', null, 'Claude Code 工具集'),
        h('p', { style: { fontSize: 13, color: 'var(--text-muted)', marginTop: 4 } },
          '统一管理 Claude Code 各类扩展工具，连接不同的使用场景'
        )
      )
    ),
    h('div', { className: 'claude-code-grid', style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
      gap: 16,
    } }, toolCards),
    h('div', { style: { marginTop: 24, padding: 16, background: '#f0f5ff', border: '1px solid #d0e0ff', borderRadius: 8, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 } },
      h('p', { style: { margin: 0 } }, '💡 cc-webui 提供浏览器界面；cc-feishu-bridge 打通飞书聊天；cc-connect 桥接飞书/钉钉/企微/Telegram/Slack 等消息平台到 Claude Code。'),
      bridgeStatus || ccConnectStatus
        ? h('div', { style: { margin: '8px 0 0', fontSize: 12 } },
            bridgeStatus
              ? h('span', null,
                  '飞书桥接: cc-extensions/cc-feishu-bridge/ · ' +
                  (bridgeStatus.cli_path ? 'CLI: ' + bridgeStatus.cli_path : 'CLI 未安装')
                )
              : null,
            bridgeStatus && ccConnectStatus ? h('br') : null,
            ccConnectStatus
              ? h('span', null,
                  'CC-Connect: cc-extensions/cc-connect/ · ' +
                  (ccConnectStatus.installed ? '已安装' : '未安装') +
                  (ccConnectStatus.running ? ' · 运行中' : '')
                )
              : null
          )
        : null
    )
  );
}

function MainLayout({ currentUser, currentPage, setCurrentPage, token, onLogout, authFetch }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showPwdChange, setShowPwdChange] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [profileData, setProfileData] = useState({ display_name: '', email: '', job_title: '', department: '', phone: '', bio: '' });
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState(null);

  var isAdmin = currentUser && currentUser.role_id === 'role-admin';

  // Fetch profile data when modal opens
  useEffect(function() {
    if (!showProfile) return;
    setProfileLoading(true);
    setProfileMsg(null);
    authFetch('/api/me')
      .then(function(r) { return r.json(); })
      .then(function(data) {
        var user = data.user || data;
        setProfileData({
          display_name: user.display_name || '',
          email: user.email || '',
          job_title: user.job_title || '',
          department: user.department || '',
          phone: user.phone || '',
          bio: user.bio || '',
        });
        setProfileLoading(false);
      })
      .catch(function() {
        // Fallback to currentUser
        setProfileData({
          display_name: currentUser.display_name || '',
          email: currentUser.email || '',
          job_title: '',
          department: '',
          phone: '',
          bio: '',
        });
        setProfileLoading(false);
      });
  }, [showProfile]);

  // Close dropdown when clicking outside
  useEffect(function() {
    if (!menuOpen) return;
    var handler = function() { setMenuOpen(false); };
    document.addEventListener('click', handler);
    return function() { document.removeEventListener('click', handler); };
  }, [menuOpen]);

  var sidebarItems = [
    { key: 'chat', icon: 'chat', label: '智能助手' },
    { key: 'tasks', icon: 'tasks', label: '我的任务' },
    { key: 'projects', icon: 'projects', label: '我的项目' },
    { key: 'workrecords', icon: 'workrecords', label: '工作记录' },
    { key: 'skills', icon: 'skills', label: '技能中心' },
    { key: 'documents', icon: 'documents', label: '我的文档' },
    { key: 'mcp', icon: 'mcp', label: 'MCP 管理' },
    { key: 'claude-code', icon: 'claude-code', label: 'Claude Code' },
  ];
  var adminSidebarItems = [
    { key: 'admin-users', icon: 'admin-users', label: '用户管理' },
    { key: 'admin-roles', icon: 'admin-roles', label: '角色管理' },
  ];

  var pageMeta = {
    chat: { title: '智能助手', subtitle: '通过AI对话完成硬件设备接入' },
    tasks: { title: '我的任务', subtitle: '管理和跟踪任务进度' },
    projects: { title: '我的项目', subtitle: '项目、任务与文档管理' },
    workrecords: { title: '工作记录', subtitle: '管理工作过程中的记录和日志' },
    skills: { title: '技能中心', subtitle: '可用的技能，帮助完成硬件设备接入全流程任务' },
    documents: { title: '我的文档', subtitle: '管理非项目文档和公共文件' },
    mcp: { title: 'MCP 管理', subtitle: '管理 MCP 服务器配置和凭证' },
    'claude-code': { title: 'Claude Code', subtitle: '统一管理 Claude Code 扩展工具' },
    'admin-users': { title: '用户管理', subtitle: '管理平台用户及其权限' },
    'admin-roles': { title: '角色管理', subtitle: '管理平台角色及其权限' },
  };

  var renderContent = function() {
    switch (currentPage) {
      case 'chat':
        return React.createElement(ChatApp, { authFetch: authFetch, embedded: true, token: token });
      case 'admin-users':
        return React.createElement(AdminUsers, { authFetch: authFetch, currentUser: currentUser });
      case 'admin-roles':
        return React.createElement(AdminRoles, { authFetch: authFetch });
      case 'tasks':
        return React.createElement(TasksPage, { authFetch: authFetch });
      case 'projects':
        return React.createElement(ProjectsPage, { authFetch: authFetch });
      case 'skills':
        return React.createElement(SkillsPage, { authFetch: authFetch, currentUser: currentUser });
      case 'documents':
        return React.createElement(DocumentsPage, { authFetch: authFetch, currentUser: currentUser });
      case 'workrecords':
        return React.createElement(WorkRecordsPage, { authFetch: authFetch });
      case 'mcp':
        return React.createElement(McpPage, { authFetch: authFetch, currentUser: currentUser });
      case 'claude-code':
        return React.createElement(ClaudeCodePage, { authFetch: authFetch, currentUser: currentUser });
      default:
        return React.createElement('div', { className: 'placeholder-page' },
          React.createElement('div', { className: 'placeholder-icon' }, '🚀'),
          React.createElement('h3', null, '功能开发中'),
          React.createElement('p', null, '该页面将在后续版本中实现')
        );
    }
  };

  return React.createElement('div', { className: 'platform-layout' },
    // Main body: sidebar + content
    React.createElement('div', { className: 'platform-body' },
      // Left sidebar navigation
      React.createElement('div', { className: 'platform-sidebar' + (sidebarCollapsed ? ' collapsed' : ''), style: sidebarCollapsed && menuOpen ? { overflow: 'visible' } : {} },
        React.createElement('div', { className: 'platform-sidebar-header' },
          React.createElement('div', { className: 'sidebar-toggle-group',
            onClick: function(e) { setSidebarCollapsed(function(v) { return !v; }); }
          },
            !sidebarCollapsed ? React.createElement('div', { style: { display: 'flex', alignItems: 'center', color: 'var(--text-muted)', flexShrink: 0 } },
              React.createElement('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', style: { width: 14, height: 14 } },
                React.createElement('polyline', { points: '15 18 9 12 15 6' })
              )
            ) : null,
            sidebarCollapsed ? React.createElement('div', { className: 'header-logo' }, 'D') : null,
            !sidebarCollapsed ? React.createElement('h1', null, 'Agent Workspace') : null
          )
        ),
        React.createElement('div', { style: { flex: 1, overflowY: 'auto', overflowX: 'hidden' } },
          sidebarItems.map(function(item) {
            return React.createElement('div', {
              key: item.key,
              className: 'platform-sidebar-item ' + (currentPage === item.key ? 'active' : '') + (sidebarCollapsed ? ' collapsed' : ''),
              onClick: function() { setCurrentPage(item.key); }
            },
              React.createElement('span', { className: 'icon' }, React.createElement(Icon, { name: item.icon })),
              !sidebarCollapsed ? React.createElement('span', null, item.label) : null
            );
          }),
          isAdmin ? React.createElement(React.Fragment, null,
            !sidebarCollapsed ? React.createElement('div', { className: 'platform-sidebar-section' }, '管理') : null,
            adminSidebarItems.map(function(item) {
              return React.createElement('div', {
                key: item.key,
                className: 'platform-sidebar-item ' + (currentPage === item.key ? 'active' : '') + (sidebarCollapsed ? ' collapsed' : ''),
                onClick: function() { setCurrentPage(item.key); }
              },
                React.createElement('span', { className: 'icon' }, React.createElement(Icon, { name: item.icon })),
                !sidebarCollapsed ? React.createElement('span', null, item.label) : null
              );
            })
          ) : null
        ),
        // Sidebar bottom: user info
        React.createElement('div', { className: 'sidebar-user', style: { borderTop: '1px solid var(--border)', flexShrink: 0 } },
          React.createElement('div', {
            style: { display: 'flex', alignItems: 'center', justifyContent: sidebarCollapsed ? 'center' : 'flex-start', padding: sidebarCollapsed ? '12px 0' : '12px 16px', cursor: 'pointer', position: 'relative' },
            onClick: function(e) {
              e.stopPropagation();
              if (sidebarCollapsed) {
                setSidebarCollapsed(false);
                setTimeout(function() { setMenuOpen(true); }, 220);
              } else {
                setMenuOpen(function(v) { return !v; });
              }
            }
          },
            React.createElement('div', { style: { width: 28, height: 28, borderRadius: 6, background: '#3370ff', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 600, flexShrink: 0 } },
              currentUser ? (currentUser.display_name || currentUser.username).charAt(0).toUpperCase() : '?'
            ),
            !sidebarCollapsed ? React.createElement(React.Fragment, null,
              React.createElement('span', { style: { flex: 1, marginLeft: 10, fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                currentUser ? (currentUser.display_name || currentUser.username) : ''
              )
            ) : null,
            menuOpen ? React.createElement('div', { style: { position: 'absolute', bottom: '100%', left: sidebarCollapsed ? '50%' : 8, right: sidebarCollapsed ? 'auto' : 8, marginBottom: 4, transform: sidebarCollapsed ? 'translateX(-50%)' : 'none', minWidth: 180, whiteSpace: 'nowrap', background: '#ffffff', border: '1px solid #e8e8eb', borderRadius: 8, boxShadow: '0 -4px 12px rgba(0,0,0,0.1)', zIndex: 1000, overflow: 'hidden' } },
              React.createElement('button', { className: 'user-dropdown-item', onClick: function(e) { e.stopPropagation(); setShowProfile(true); setMenuOpen(false); } },
                React.createElement(React.Fragment, null, React.createElement(Icon, { name: 'user', size: 14 }), ' 个人信息')
              ),
              React.createElement('button', { className: 'user-dropdown-item', onClick: function(e) { e.stopPropagation(); setShowPwdChange(true); setMenuOpen(false); } },
                React.createElement(React.Fragment, null, React.createElement(Icon, { name: 'lock', size: 14 }), ' 修改密码')
              ),
              React.createElement('button', { className: 'user-dropdown-item danger', onClick: function(e) { e.stopPropagation(); onLogout(); } },
                React.createElement(React.Fragment, null, React.createElement(Icon, { name: 'log-out', size: 14 }), ' 退出登录')
              )
            ) : null
          )
        )
      ),
      // Content area
      React.createElement('div', { className: 'content-area' },

        renderContent(),
        React.createElement('div', { className: 'platform-footer' },
          React.createElement('span', null, 'Agent Workspace v1.0'),
          React.createElement('span', null, new Date().toLocaleDateString())
        )
      )
    ),
    // Modals
    showProfile ? React.createElement('div', { className: 'modal-overlay', onClick: function() { setShowProfile(false); } },
      React.createElement('div', { className: 'modal-content', onClick: function(e) { e.stopPropagation(); } },
        React.createElement('h3', null, '个人信息'),
        profileLoading
          ? React.createElement('div', { style: { padding: 24, textAlign: 'center', color: 'var(--text-secondary)' } }, '加载中...')
          : React.createElement('div', { className: 'profile-form' },
              React.createElement('div', { className: 'form-row' },
                React.createElement('label', null, '显示名称'),
                React.createElement('input', { value: profileData.display_name, onChange: function(e) { setProfileData(function(f) { return { ...f, display_name: e.target.value }; }); }, placeholder: '输入显示名称' })
              ),
              React.createElement('div', { className: 'form-row' },
                React.createElement('label', null, '邮箱'),
                React.createElement('input', { value: profileData.email, onChange: function(e) { setProfileData(function(f) { return { ...f, email: e.target.value }; }); }, placeholder: '输入邮箱地址' })
              ),
              React.createElement('div', { className: 'form-row' },
                React.createElement('label', null, '职位'),
                React.createElement('input', { value: profileData.job_title, onChange: function(e) { setProfileData(function(f) { return { ...f, job_title: e.target.value }; }); }, placeholder: '输入职位' })
              ),
              React.createElement('div', { className: 'form-row' },
                React.createElement('label', null, '部门'),
                React.createElement('input', { value: profileData.department, onChange: function(e) { setProfileData(function(f) { return { ...f, department: e.target.value }; }); }, placeholder: '输入部门' })
              ),
              React.createElement('div', { className: 'form-row' },
                React.createElement('label', null, '电话'),
                React.createElement('input', { value: profileData.phone, onChange: function(e) { setProfileData(function(f) { return { ...f, phone: e.target.value }; }); }, placeholder: '输入电话号码' })
              ),
              React.createElement('div', { className: 'form-row' },
                React.createElement('label', null, '个人简介'),
                React.createElement('textarea', { value: profileData.bio, onChange: function(e) { setProfileData(function(f) { return { ...f, bio: e.target.value }; }); }, placeholder: '输入个人简介...' })
              ),
              profileMsg ? React.createElement('div', {
                style: {
                  padding: '8px 12px', borderRadius: 6, fontSize: 13,
                  background: profileMsg.type === 'success' ? '#f0fdf4' : '#fef2f2',
                  color: profileMsg.type === 'success' ? '#16a34a' : '#dc2626',
                  border: '1px solid ' + (profileMsg.type === 'success' ? '#bbf7d0' : '#fecaca')
                }
              }, profileMsg.text) : null
            ),
        profileLoading ? null : React.createElement('div', { className: 'modal-actions' },
          React.createElement('button', { className: 'admin-btn admin-btn-secondary', onClick: function() { setShowProfile(false); } }, '取消'),
          React.createElement('button', { className: 'admin-btn admin-btn-primary',
            onClick: async function() {
              setProfileSaving(true);
              setProfileMsg(null);
              try {
                var res = await authFetch('/api/me/profile', {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(profileData),
                });
                if (res.ok) {
                  var data = await res.json();
                  var updatedUser = data.user || data;
                  if (updatedUser.display_name) {
                    var stored = JSON.parse(localStorage.getItem('currentUser') || '{}');
                    stored.display_name = updatedUser.display_name;
                    localStorage.setItem('currentUser', JSON.stringify(stored));
                  }
                  setProfileMsg({ type: 'success', text: '个人信息已更新' });
                  setTimeout(function() { setShowProfile(false); setProfileMsg(null); }, 1500);
                } else {
                  setProfileMsg({ type: 'error', text: '保存失败' });
                }
              } catch (e) {
                setProfileMsg({ type: 'error', text: '保存失败: ' + e.message });
              }
              setProfileSaving(false);
            },
            disabled: profileSaving
          }, profileSaving ? '保存中...' : '保存')
        )
      )
    ) : null,
    showPwdChange ? React.createElement(ChangePasswordDialog, {
      authFetch: authFetch,
      onClose: function() { setShowPwdChange(false); }
    }) : null
  );
}

// =======================================================================
// App - Root Component
// =======================================================================