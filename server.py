#!/usr/bin/env python3
import json
import threading
import time
import os
from datetime import datetime, timedelta
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

DATA_FILE = 'data.json'
LOG_FILE = 'reminders.log'
WORK_START = 9
WORK_END = 22

def load_data():
    if os.path.exists(DATA_FILE):
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {
        'rooms': [
            {
                'id': 1,
                'name': '大会议室A',
                'location': '3楼东侧',
                'capacity': 20,
                'equipment': ['投影仪', '白板', '视频会议'],
                'maintenance': []
            },
            {
                'id': 2,
                'name': '中会议室B',
                'location': '3楼西侧',
                'capacity': 10,
                'equipment': ['投影仪', '白板'],
                'maintenance': []
            },
            {
                'id': 3,
                'name': '小会议室C',
                'location': '2楼',
                'capacity': 6,
                'equipment': ['白板'],
                'maintenance': []
            }
        ],
        'bookings': []
    }

def save_data(data):
    with open(DATA_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

def generate_recurring_instances(booking, months=3):
    if not booking.get('recurring') or booking['recurring'] == 'none':
        return [booking]
    
    instances = []
    start_date = datetime.strptime(booking['date'], '%Y-%m-%d')
    interval = 7 if booking['recurring'] == 'weekly' else 14
    
    max_days = months * 31
    i = 0
    while True:
        instance_date = start_date + timedelta(days=i * interval)
        if (instance_date - start_date).days > max_days:
            break
        instance = booking.copy()
        instance['date'] = instance_date.strftime('%Y-%m-%d')
        instance['recurring_id'] = booking['id']
        instance['id'] = f"{booking['id']}_{i}"
        instances.append(instance)
        i += 1
    
    return instances

def check_conflict(new_booking, all_bookings):
    new_instances = generate_recurring_instances(new_booking, months=3)
    
    for existing in all_bookings:
        if existing.get('cancelled'):
            continue
        if 'recurring_id' in existing and existing.get('single_cancelled'):
            continue
        
        existing_instances = generate_recurring_instances(existing, months=3)
        
        for new_inst in new_instances:
            for exist_inst in existing_instances:
                if new_inst['room_id'] != exist_inst['room_id']:
                    continue
                if new_inst['date'] != exist_inst['date']:
                    continue
                if new_inst.get('id') and new_inst['id'].startswith(str(exist_inst.get('recurring_id', ''))):
                    continue
                if exist_inst.get('id') and str(exist_inst['id']).startswith(str(new_inst.get('recurring_id', ''))):
                    continue
                
                new_start = int(new_inst['start_time'].replace(':', ''))
                new_end = int(new_inst['end_time'].replace(':', ''))
                exist_start = int(exist_inst['start_time'].replace(':', ''))
                exist_end = int(exist_inst['end_time'].replace(':', ''))
                
                if not (new_end <= exist_start or new_start >= exist_end):
                    return True, f"时间冲突: {new_inst['date']} {new_inst['start_time']}-{new_inst['end_time']} 与已有预订冲突"
    
    return False, None

def check_maintenance(booking):
    data = load_data()
    room = next((r for r in data['rooms'] if r['id'] == booking['room_id']), None)
    if not room:
        return False
    
    booking_date = datetime.strptime(booking['date'], '%Y-%m-%d').weekday()
    booking_start = int(booking['start_time'].replace(':', ''))
    booking_end = int(booking['end_time'].replace(':', ''))
    
    for mt in room.get('maintenance', []):
        mt_start = int(mt['start_time'].replace(':', ''))
        mt_end = int(mt['end_time'].replace(':', ''))
        if booking_date == mt['weekday']:
            if not (booking_end <= mt_start or booking_start >= mt_end):
                return True
    
    return False

def calculate_usage():
    data = load_data()
    today = datetime.now()
    week_start = today - timedelta(days=today.weekday())
    
    usage = {}
    for room in data['rooms']:
        room_id = room['id']
        total_available = (WORK_END - WORK_START) * 5
        total_booked = 0
        
        for booking in data['bookings']:
            if booking.get('cancelled'):
                continue
            if booking['room_id'] != room_id:
                continue
            
            booking_date = datetime.strptime(booking['date'], '%Y-%m-%d')
            if booking_date < week_start:
                continue
            
            start_h = int(booking['start_time'].split(':')[0])
            end_h = int(booking['end_time'].split(':')[0])
            start_m = int(booking['start_time'].split(':')[1])
            end_m = int(booking['end_time'].split(':')[1])
            
            duration = (end_h - start_h) + (end_m - start_m) / 60
            total_booked += duration
        
        rate = (total_booked / total_available) * 100 if total_available > 0 else 0
        usage[room_id] = {
            'room_name': room['name'],
            'booked_hours': round(total_booked, 1),
            'available_hours': total_available,
            'rate': round(rate, 1)
        }
    
    return usage

def check_reminders():
    data = load_data()
    now = datetime.now()
    has_updates = False
    
    for booking in data['bookings']:
        if booking.get('cancelled'):
            continue
        if booking.get('reminder_sent', False):
            continue
        
        booking_datetime = datetime.strptime(
            f"{booking['date']} {booking['start_time']}",
            '%Y-%m-%d %H:%M'
        )
        
        time_diff = (booking_datetime - now).total_seconds() / 60
        
        if 14 <= time_diff <= 16:
            room = next((r for r in data['rooms'] if r['id'] == booking['room_id']), None)
            room_name = room['name'] if room else '未知会议室'
            
            log_msg = f"[{now.strftime('%Y-%m-%d %H:%M:%S')}] 提醒: 会议 '{booking['topic']}' 将在15分钟后开始！会议室: {room_name}, 时间: {booking['start_time']}-{booking['end_time']}, 参与人: {', '.join(booking['attendees'])}\n"
            
            with open(LOG_FILE, 'a', encoding='utf-8') as f:
                f.write(log_msg)
            
            booking['reminder_sent'] = True
            has_updates = True
            
            print(log_msg.strip())
    
    if has_updates:
        save_data(data)

def reminder_thread():
    while True:
        try:
            check_reminders()
        except Exception as e:
            print(f"提醒线程错误: {e}")
        time.sleep(60)

class RequestHandler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200):
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))
    
    def send_file(self, filepath, content_type):
        if os.path.exists(filepath):
            with open(filepath, 'rb') as f:
                content = f.read()
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(content)
        else:
            self.send_response(404)
            self.end_headers()
    
    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        params = parse_qs(parsed.query)
        
        if path == '/':
            self.send_file('static/index.html', 'text/html; charset=utf-8')
        elif path == '/style.css':
            self.send_file('static/style.css', 'text/css; charset=utf-8')
        elif path == '/app.js':
            self.send_file('static/app.js', 'application/javascript; charset=utf-8')
        elif path == '/api/rooms':
            data = load_data()
            self.send_json(data['rooms'])
        elif path == '/api/bookings':
            data = load_data()
            bookings = [b for b in data['bookings'] if not b.get('cancelled')]
            self.send_json(bookings)
        elif path == '/api/usage':
            usage = calculate_usage()
            self.send_json(usage)
        else:
            self.send_response(404)
            self.end_headers()
    
    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        
        content_length = int(self.headers['Content-Length'])
        body = self.rfile.read(content_length)
        data = json.loads(body)
        
        if path == '/api/bookings':
            db_data = load_data()
            
            if check_maintenance(data):
                self.send_json({'success': False, 'error': '该时段为维护时间，不可预订'}, 400)
                return
            
            conflict, msg = check_conflict(data, db_data['bookings'])
            if conflict:
                self.send_json({'success': False, 'error': msg}, 400)
                return
            
            data['id'] = int(time.time() * 1000)
            data['cancelled'] = False
            data['reminder_sent'] = False
            db_data['bookings'].append(data)
            save_data(db_data)
            self.send_json({'success': True, 'booking': data})
        
        elif path == '/api/check-conflict':
            db_data = load_data()
            conflict, msg = check_conflict(data, db_data['bookings'])
            self.send_json({'conflict': conflict, 'message': msg})
        
        else:
            self.send_response(404)
            self.end_headers()
    
    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = parsed.path
        params = parse_qs(parsed.query)
        
        if path == '/api/bookings':
            booking_id = int(params.get('id', [0])[0])
            cancel_all = params.get('cancel_all', ['false'])[0] == 'true'
            
            db_data = load_data()
            now = datetime.now()
            
            for booking in db_data['bookings']:
                booking_datetime = datetime.strptime(
                    f"{booking['date']} {booking['start_time']}",
                    '%Y-%m-%d %H:%M'
                )
                time_diff = (booking_datetime - now).total_seconds() / 60
                
                if time_diff < 60:
                    self.send_json({'success': False, 'error': '距离会议开始不足1小时，无法取消'}, 400)
                    return
                
                if booking['id'] == booking_id:
                    if cancel_all and booking.get('recurring') and booking['recurring'] != 'none':
                        rid = booking['id']
                        for b in db_data['bookings']:
                            if b.get('recurring_id') == rid or b['id'] == rid:
                                b['cancelled'] = True
                    else:
                        booking['cancelled'] = True
                    save_data(db_data)
                    self.send_json({'success': True})
                    return
            
            self.send_json({'success': False, 'error': '预订不存在'}, 404)
        
        else:
            self.send_response(404)
            self.end_headers()
    
    def log_message(self, format, *args):
        pass

def run():
    os.makedirs('static', exist_ok=True)
    
    server = HTTPServer(('localhost', 8080), RequestHandler)
    print("会议室预订管理系统启动中...")
    print("访问地址: http://localhost:8080")
    
    reminder_thread_obj = threading.Thread(target=reminder_thread, daemon=True)
    reminder_thread_obj.start()
    
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n服务器停止")
        server.shutdown()

if __name__ == '__main__':
    run()
