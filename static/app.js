const API_BASE = '';
const DAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WORK_START = 9;
const WORK_END = 22;
const SLOT_HEIGHT = 24;

let currentWeekStart = new Date();
currentWeekStart.setDate(currentWeekStart.getDate() - currentWeekStart.getDay());
currentWeekStart.setHours(0, 0, 0, 0);

let allRooms = [];
let allBookings = [];
let currentBookingId = null;

document.addEventListener('DOMContentLoaded', () => {
    initTabs();
    initTimeSelects();
    setDefaultDate();
    loadRooms();
    loadBookings();
    initCalendarControls();
    initBookingForm();
    initModal();
    renderCalendar();
    loadStats();
    updateTimeMarker();
    setInterval(updateTimeMarker, 60000);
});

function initTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            
            btn.classList.add('active');
            document.getElementById(`${btn.dataset.tab}-tab`).classList.add('active');
            
            if (btn.dataset.tab === 'stats') {
                loadStats();
            }
            if (btn.dataset.tab === 'booking') {
                renderBookingsList();
            }
        });
    });
}

function initTimeSelects() {
    const startTimeSelect = document.getElementById('start-time');
    const endTimeSelect = document.getElementById('end-time');
    
    for (let h = WORK_START; h < WORK_END; h++) {
        for (let m = 0; m < 60; m += 30) {
            const time = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
            startTimeSelect.add(new Option(time, time));
            endTimeSelect.add(new Option(time, time));
        }
    }
    
    startTimeSelect.addEventListener('change', () => {
        const startIdx = startTimeSelect.selectedIndex;
        endTimeSelect.selectedIndex = Math.max(startIdx + 1, endTimeSelect.selectedIndex);
    });
}

function setDefaultDate() {
    const today = new Date();
    const dateStr = today.toISOString().split('T')[0];
    document.getElementById('booking-date').value = dateStr;
}

async function loadRooms() {
    try {
        const res = await fetch(`${API_BASE}/api/rooms`);
        allRooms = await res.json();
        
        const roomSelect = document.getElementById('room-select');
        roomSelect.innerHTML = '';
        allRooms.forEach(room => {
            roomSelect.add(new Option(`${room.name} (${room.location})`, room.id));
        });
        
        renderRooms();
    } catch (e) {
        console.error('加载会议室失败:', e);
    }
}

function renderRooms() {
    const container = document.getElementById('rooms-list');
    container.innerHTML = allRooms.map(room => `
        <div class="room-card">
            <h3>${room.name}</h3>
            <p><strong>位置:</strong> ${room.location}</p>
            <p><strong>容量:</strong> ${room.capacity} 人</p>
            <div class="equipment-tags">
                ${room.equipment.map(e => `<span class="equipment-tag">${e}</span>`).join('')}
            </div>
        </div>
    `).join('');
}

async function loadBookings() {
    try {
        const res = await fetch(`${API_BASE}/api/bookings`);
        allBookings = await res.json();
        renderCalendar();
        renderBookingsList();
    } catch (e) {
        console.error('加载预订失败:', e);
    }
}

function renderBookingsList() {
    const container = document.getElementById('bookings-list-container');
    const today = new Date().toISOString().split('T')[0];
    
    const futureBookings = allBookings
        .filter(b => !b.cancelled && b.date >= today)
        .sort((a, b) => {
            if (a.date !== b.date) return a.date.localeCompare(b.date);
            return a.start_time.localeCompare(b.start_time);
        });
    
    if (futureBookings.length === 0) {
        container.innerHTML = '<div class="empty-state"><p>暂无预订</p></div>';
        return;
    }
    
    container.innerHTML = futureBookings.map(booking => {
        const room = allRooms.find(r => r.id === booking.room_id);
        const roomName = room ? room.name : '未知';
        const recurringText = booking.recurring === 'weekly' ? '（每周）' : 
                              booking.recurring === 'biweekly' ? '（每两周）' : '';
        
        return `
            <div class="booking-card" data-id="${booking.id}">
                <div class="booking-info">
                    <h4>${booking.topic}${recurringText}</h4>
                    <p><strong>会议室:</strong> ${roomName}</p>
                    <p><strong>日期:</strong> ${booking.date}</p>
                    <p><strong>时间:</strong> ${booking.start_time} - ${booking.end_time}</p>
                    <p><strong>参与人:</strong> ${booking.attendees.join(', ')}</p>
                </div>
                <div class="booking-actions">
                    <button onclick="cancelBooking(${booking.id}, ${booking.recurring !== 'none'})">取消</button>
                </div>
            </div>
        `;
    }).join('');
}

async function loadStats() {
    try {
        const res = await fetch(`${API_BASE}/api/usage`);
        const stats = await res.json();
        
        const container = document.getElementById('stats-container');
        container.innerHTML = Object.values(stats).map(stat => `
            <div class="stat-card">
                <h3>${stat.room_name}</h3>
                <div class="stat-value">${stat.rate}%</div>
                <div class="stat-label">本周使用率</div>
                <div style="margin-top:12px;font-size:13px;opacity:0.9;">
                    已预订 ${stat.booked_hours} 小时 / 可用 ${stat.available_hours} 小时
                </div>
            </div>
        `).join('');
    } catch (e) {
        console.error('加载统计失败:', e);
    }
}

function initCalendarControls() {
    document.getElementById('prev-week').addEventListener('click', () => {
        currentWeekStart.setDate(currentWeekStart.getDate() - 7);
        renderCalendar();
    });
    
    document.getElementById('next-week').addEventListener('click', () => {
        currentWeekStart.setDate(currentWeekStart.getDate() + 7);
        renderCalendar();
    });
    
    document.getElementById('today-btn').addEventListener('click', () => {
        currentWeekStart = new Date();
        currentWeekStart.setDate(currentWeekStart.getDate() - currentWeekStart.getDay());
        currentWeekStart.setHours(0, 0, 0, 0);
        renderCalendar();
    });
}

function renderCalendar() {
    const grid = document.getElementById('calendar-grid');
    const timeAxis = document.querySelector('.time-axis');
    
    const weekEnd = new Date(currentWeekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    
    const startStr = currentWeekStart.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
    const endStr = weekEnd.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
    document.getElementById('week-display').textContent = `${startStr} - ${endStr}`;
    
    const totalWorkMinutes = (WORK_END - WORK_START) * 60;
    const timeSlotsHeight = 100;
    
    timeAxis.innerHTML = '<div class="room-header"></div>';
    for (let h = WORK_START; h < WORK_END; h++) {
        const timeLabel = document.createElement('div');
        const slotHeightPercent = (60 / totalWorkMinutes) * 100;
        timeLabel.style.cssText = `height:${slotHeightPercent}%;padding:0 8px;font-size:12px;color:#5f6368;border-bottom:1px solid #dadce0;border-right:1px solid #dadce0;display:flex;align-items:flex-start;box-sizing:border-box;`;
        timeLabel.textContent = `${h}:00`;
        timeAxis.appendChild(timeLabel);
    }
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    let columnsHtml = '';
    
    for (let d = 0; d < 7; d++) {
        const date = new Date(currentWeekStart);
        date.setDate(date.getDate() + d);
        const dateStr = date.toISOString().split('T')[0];
        const isToday = date.getTime() === today.getTime();
        
        columnsHtml += `
            <div class="day-column" data-date="${dateStr}">
                <div class="day-header ${isToday ? 'today' : ''}">
                    <div class="day-name">${DAYS[d]}</div>
                    <div class="day-date">${date.getDate()}</div>
                </div>
                <div class="time-slots" style="position:relative;height:${timeSlotsHeight}%;">
                </div>
            </div>
        `;
    }
    
    grid.innerHTML = columnsHtml;
    
    allBookings.forEach(booking => {
        if (booking.cancelled) return;
        
        const bookingDate = new Date(booking.date);
        const weekEnd = new Date(currentWeekStart);
        weekEnd.setDate(weekEnd.getDate() + 6);
        
        if (bookingDate < currentWeekStart || bookingDate > weekEnd) return;
        
        const dayDiff = Math.floor((bookingDate - currentWeekStart) / (1000 * 60 * 60 * 24));
        if (dayDiff < 0 || dayDiff > 6) return;
        
        const column = grid.children[dayDiff];
        if (!column) return;
        
        const timeSlots = column.querySelector('.time-slots');
        
        const [startH, startM] = booking.start_time.split(':').map(Number);
        const [endH, endM] = booking.end_time.split(':').map(Number);
        
        let displayStartH = startH;
        let displayStartM = startM;
        let displayEndH = endH;
        let displayEndM = endM;
        let isOverTime = false;
        
        if (startH < WORK_START || (startH === WORK_START && startM < 0)) {
            displayStartH = WORK_START;
            displayStartM = 0;
            isOverTime = true;
        }
        
        if (endH > WORK_END || (endH === WORK_END && endM > 0)) {
            displayEndH = WORK_END;
            displayEndM = 0;
            isOverTime = true;
        }
        
        if (displayStartH >= WORK_END || displayEndH <= WORK_START) {
            return;
        }
        
        const startMinutes = (displayStartH - WORK_START) * 60 + displayStartM;
        const endMinutes = (displayEndH - WORK_START) * 60 + displayEndM;
        const duration = endMinutes - startMinutes;
        
        const top = (startMinutes / totalWorkMinutes) * 100;
        const height = (duration / totalWorkMinutes) * 100;
        
        const room = allRooms.find(r => r.id === booking.room_id);
        const roomName = room ? room.name : '';
        
        const event = document.createElement('div');
        event.className = `booking-event room-${booking.room_id} ${booking.recurring !== 'none' ? 'recurring' : ''}`;
        event.style.cssText = `top:${top}%;height:${height}%;left:4px;right:4px;position:absolute;`;
        
        let displayText = `<strong>${roomName}</strong><br>${booking.topic}`;
        if (isOverTime) {
            displayText += '<br><span style="font-size:10px;color:#ffeb3b;">⚠超出工作时间</span>';
        }
        event.innerHTML = displayText;
        event.addEventListener('click', () => showBookingModal(booking));
        
        timeSlots.appendChild(event);
    });
}

function updateTimeMarker() {
    const now = new Date();
    const dayOfWeek = now.getDay();
    
    const column = document.querySelector(`.day-column:nth-child(${dayOfWeek + 1}) .time-slots`);
    if (!column) return;
    
    document.querySelectorAll('.time-marker').forEach(m => m.remove());
    
    const hours = now.getHours();
    const minutes = now.getMinutes();
    
    if (hours >= WORK_START && hours < WORK_END) {
        const totalWorkMinutes = (WORK_END - WORK_START) * 60;
        const elapsedMinutes = (hours - WORK_START) * 60 + minutes;
        const top = (elapsedMinutes / totalWorkMinutes) * 100;
        
        const marker = document.createElement('div');
        marker.className = 'time-marker';
        marker.style.top = `${top}%`;
        column.appendChild(marker);
    }
}

function initBookingForm() {
    const form = document.getElementById('booking-form');
    
    document.getElementById('check-conflict-btn').addEventListener('click', async () => {
        const formData = getFormData();
        if (!formData) return;
        
        try {
            const res = await fetch(`${API_BASE}/api/check-conflict`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData)
            });
            const data = await res.json();
            
            if (data.conflict) {
                showToast('时间冲突: ' + data.message, 'error');
            } else {
                showToast('该时间段可用', 'success');
            }
        } catch (e) {
            showToast('检查失败', 'error');
        }
    });
    
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const formData = getFormData();
        if (!formData) return;
        
        try {
            const res = await fetch(`${API_BASE}/api/bookings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData)
            });
            const data = await res.json();
            
            if (data.success) {
                showToast('预订成功！', 'success');
                form.reset();
                setDefaultDate();
                await loadBookings();
            } else {
                showToast(data.error || '预订失败', 'error');
            }
        } catch (e) {
            showToast('预订失败', 'error');
        }
    });
}

function getFormData() {
    const roomId = parseInt(document.getElementById('room-select').value);
    const date = document.getElementById('booking-date').value;
    const startTime = document.getElementById('start-time').value;
    const endTime = document.getElementById('end-time').value;
    const recurring = document.getElementById('recurring').value;
    const topic = document.getElementById('topic').value.trim();
    const attendees = document.getElementById('attendees').value.split(',').map(a => a.trim()).filter(a => a);
    
    if (!topic || attendees.length === 0) {
        showToast('请填写完整信息', 'error');
        return null;
    }
    
    if (startTime >= endTime) {
        showToast('结束时间必须晚于开始时间', 'error');
        return null;
    }
    
    return {
        room_id: roomId,
        date,
        start_time: startTime,
        end_time: endTime,
        recurring,
        topic,
        attendees
    };
}

function initModal() {
    const modal = document.getElementById('modal');
    const closeBtn = modal.querySelector('.close');
    
    closeBtn.addEventListener('click', () => {
        modal.classList.remove('show');
    });
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.classList.remove('show');
        }
    });
    
    document.getElementById('cancel-single-btn').addEventListener('click', () => {
        if (currentBookingId !== null) {
            cancelBooking(currentBookingId, false);
            modal.classList.remove('show');
        }
    });
    
    document.getElementById('cancel-all-btn').addEventListener('click', () => {
        if (currentBookingId !== null) {
            cancelBooking(currentBookingId, true);
            modal.classList.remove('show');
        }
    });
}

function showBookingModal(booking) {
    const modal = document.getElementById('modal');
    const modalBody = document.getElementById('modal-body');
    
    const room = allRooms.find(r => r.id === booking.room_id);
    const roomName = room ? room.name : '未知';
    const recurringText = booking.recurring === 'weekly' ? '（每周重复）' : 
                          booking.recurring === 'biweekly' ? '（每两周重复）' : '';
    
    modalBody.innerHTML = `
        <p><strong>主题:</strong> ${booking.topic}${recurringText}</p>
        <p><strong>会议室:</strong> ${roomName}</p>
        <p><strong>日期:</strong> ${booking.date}</p>
        <p><strong>时间:</strong> ${booking.start_time} - ${booking.end_time}</p>
        <p><strong>参与人:</strong> ${booking.attendees.join(', ')}</p>
    `;
    
    currentBookingId = booking.id;
    
    const cancelAllBtn = document.getElementById('cancel-all-btn');
    if (booking.recurring && booking.recurring !== 'none') {
        cancelAllBtn.style.display = 'block';
    } else {
        cancelAllBtn.style.display = 'none';
    }
    
    modal.classList.add('show');
}

async function cancelBooking(bookingId, cancelAll = false) {
    if (!confirm(cancelAll ? '确定要取消全部重复预订吗？' : '确定要取消该预订吗？')) {
        return;
    }
    
    try {
        const url = `${API_BASE}/api/bookings?id=${bookingId}&cancel_all=${cancelAll}`;
        const res = await fetch(url, { method: 'DELETE' });
        const data = await res.json();
        
        if (data.success) {
            showToast('取消成功', 'success');
            await loadBookings();
        } else {
            showToast(data.error || '取消失败', 'error');
        }
    } catch (e) {
        showToast('取消失败', 'error');
    }
}

function showToast(message, type = '') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = 'toast show';
    if (type) {
        toast.classList.add(type);
    }
    
    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}
