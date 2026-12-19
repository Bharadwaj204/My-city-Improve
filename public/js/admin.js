document.addEventListener('DOMContentLoaded', () => {
  const tbl = document.querySelector('#tbl tbody');
  const loadBtn = document.getElementById('load');
  const statusFilter = document.getElementById('status-filter');
  const searchFilter = document.getElementById('search-filter');
  
  // Stats elements
  const totalCountEl = document.getElementById('total-count');
  const pendingCountEl = document.getElementById('pending-count');
  const progressCountEl = document.getElementById('progress-count');
  const resolvedCountEl = document.getElementById('resolved-count');
  
  // Sorting state
  let currentSort = { column: 'id', direction: 'asc' };
  
  function getToken(){ return localStorage.getItem('mycity_token'); }
  
  // Add event listeners for sorting
  document.querySelectorAll('th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const column = th.dataset.sort;
      if (currentSort.column === column) {
        currentSort.direction = currentSort.direction === 'asc' ? 'desc' : 'asc';
      } else {
        currentSort.column = column;
        currentSort.direction = 'asc';
      }
      updateSortIndicators();
      load();
    });
  });
  
  function updateSortIndicators() {
    document.querySelectorAll('th[data-sort]').forEach(th => {
      const column = th.dataset.sort;
      if (column === currentSort.column) {
        th.innerHTML = `${th.textContent.replace(/ ↕| ↑| ↓/, '')} ${currentSort.direction === 'asc' ? '↑' : '↓'}`;
      } else {
        th.innerHTML = `${th.textContent.replace(/ ↕| ↑| ↓/, '')} ↕`;
      }
    });
  }
  
  // Add event listeners for filters
  statusFilter.addEventListener('change', load);
  searchFilter.addEventListener('input', load);
  
  async function load() {
    tbl.innerHTML = '<tr><td colspan="6">Loading...</td></tr>';
    const headers = {};
    const token = getToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;
    
    const res = await fetch('/api/complaints', { headers });
    const all = await res.json();
    if (!res.ok) {
      if (res.status === 401) {
        tbl.innerHTML = '<tr><td colspan="6">Unauthorized. Please <a href="/admin-login.html">login</a>.</td></tr>';
        return;
      }
      tbl.innerHTML = `<tr><td colspan="6">Error: ${JSON.stringify(all)}</td></tr>`;
      return;
    }
    
    // Update stats
    updateStats(all);
    
    // Apply filters
    let filtered = [...all];
    
    // Status filter
    const statusValue = statusFilter.value;
    if (statusValue !== 'all') {
      filtered = filtered.filter(c => c.status === statusValue);
    }
    
    // Search filter
    const searchValue = searchFilter.value.toLowerCase();
    if (searchValue) {
      filtered = filtered.filter(c => 
        c._id.toLowerCase().includes(searchValue) || 
        c.description.toLowerCase().includes(searchValue) ||
        (c.email && c.email.toLowerCase().includes(searchValue))
      );
    }
    
    // Apply sorting
    filtered.sort((a, b) => {
      let aVal, bVal;
      
      switch(currentSort.column) {
        case 'id':
          aVal = a._id;
          bVal = b._id;
          break;
        case 'description':
          aVal = a.description;
          bVal = b.description;
          break;
        case 'location':
          aVal = a.lat && a.lng ? `${a.lat},${a.lng}` : '';
          bVal = b.lat && b.lng ? `${b.lat},${b.lng}` : '';
          break;
        case 'status':
          aVal = a.status;
          bVal = b.status;
          break;
        default:
          aVal = a._id;
          bVal = b._id;
      }
      
      if (aVal < bVal) return currentSort.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return currentSort.direction === 'asc' ? 1 : -1;
      return 0;
    });
    
    if (!filtered.length) {
      tbl.innerHTML = '<tr><td colspan="6">No complaints match the current filters</td></tr>';
      return;
    }
    
    tbl.innerHTML = '';
    filtered.forEach(c => {
      const statusClass = `status-${c.status.toLowerCase().replace(' ', '-')}`;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${c._id}</td>
        <td>${escapeHtml(c.description)}<br/><small>${c.email || ''}</small></td>
        <td>${c.photoUrl ? `<a href="${c.photoUrl}" target="_blank"><img src="${c.photoUrl}" class="thumb"/></a>` : ''}</td>
        <td>${c.lat ? c.lat + ',' + c.lng : ''}</td>
        <td><span class="status-badge ${statusClass}">${c.status}</span></td>
        <td class="actions">
          <button class="set btn-small" data-id="${c._id}" data-status="In Progress">In Progress</button>
          <button class="set btn-small" data-id="${c._id}" data-status="Resolved">Resolve</button>
        </td>
      `;
      tbl.appendChild(tr);
    });
    
    Array.from(document.querySelectorAll('button.set')).forEach(b => b.addEventListener('click', onSet));
  }
  
  function updateStats(complaints) {
    totalCountEl.textContent = complaints.length;
    
    const pending = complaints.filter(c => c.status === 'Pending').length;
    const progress = complaints.filter(c => c.status === 'In Progress').length;
    const resolved = complaints.filter(c => c.status === 'Resolved').length;
    
    pendingCountEl.textContent = pending;
    progressCountEl.textContent = progress;
    resolvedCountEl.textContent = resolved;
  }
  
  function escapeHtml(s){ return (s||'').replace(/[&<>"']/g, m=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"}[m])); }
  
  async function onSet(e){
    const id = e.currentTarget.dataset.id;
    const status = e.currentTarget.dataset.status;
    const token = getToken();
    if (!token) return alert('Please login first: /admin-login.html');
    
    const res = await fetch(`/api/complaints/${id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type':'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify({ status })
    });
    const body = await res.json();
    if (res.ok) {
      alert('Updated'); load();
    } else {
      alert('Error: ' + (body.error || JSON.stringify(body)));
    }
  }
  
  loadBtn.addEventListener('click', load);
  load();
});