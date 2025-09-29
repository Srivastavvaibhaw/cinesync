class CameraView {
    constructor() {
        this.roomData = null;
        this.ws = null;
        this.localCameraStream = null;
        this.cameraFeeds = new Map();
        this.cameraPeers = new Map();
        this.currentView = 'grid'; // 'grid' or 'speaker'
        this.selectedSpeaker = null;
        this.participants = new Map();
        this.isConnected = false;
        
        this.init();
    }
    
    async init() {
        // Load room data from session storage or URL
        await this.loadRoomData();
        
        if (!this.roomData) {
            this.showError('No camera data found. Please return to the main room.');
            return;
        }
        
        this.setupUI();
        this.setupEventListeners();
        await this.connectToRoom();
        await this.initializeCamera();
    }
    
    async loadRoomData() {
        // First try session storage
        const storedData = sessionStorage.getItem('cameraViewData');
        
        if (storedData) {
            this.roomData = JSON.parse(storedData);
            return;
        }
        
        // Fallback to URL parameters
        const params = new URLSearchParams(window.location.search);
        const roomCode = params.get('room');
        
        if (roomCode) {
            // Create minimal room data
            this.roomData = {
                roomCode: roomCode,
                userId: this.generateUserId(),
                userName: 'Camera Viewer',
                role: 'guest',
                isCameraOn: false,
                isMicOn: true,
                participants: [],
                cameraFeeds: []
            };
        }
    }
    
    generateUserId() {
        return 'user_' + Math.random().toString(36).substr(2, 9);
    }
    
    setupUI() {
        document.getElementById('cameraViewRoomCode').textContent = this.roomData.roomCode;
        document.getElementById('cameraViewTitle').textContent = `Camera View - Room ${this.roomData.roomCode}`;
        
        // Load participants
        this.roomData.participants.forEach(([userId, participant]) => {
            this.participants.set(userId, participant);
        });
        
        // Update camera controls
        this.updateCameraControls();
        this.updateUI();
        
        // Show loading initially
        document.getElementById('cameraLoadingOverlay').style.display = 'flex';
    }
    
    setupEventListeners() {
        // Back to room
        document.getElementById('backToRoom')?.addEventListener('click', () => {
            this.goBackToRoom();
        });
        
        // View toggles
        document.getElementById('gridViewBtn')?.addEventListener('click', () => this.switchView('grid'));
        document.getElementById('speakerViewBtn')?.addEventListener('click', () => this.switchView('speaker'));
        
        // Camera controls
        document.getElementById('toggleCameraBtn')?.addEventListener('click', () => this.toggleCamera());
        document.getElementById('toggleMicBtn')?.addEventListener('click', () => this.toggleMicrophone());
        document.getElementById('enableCameraBtn')?.addEventListener('click', () => this.toggleCamera());
        
        // Large camera modal
        document.getElementById('closeLargeCameraModal')?.addEventListener('click', () => {
            this.closeLargeCameraModal();
        });
        
        // Modal background click
        document.getElementById('largeCameraModal')?.addEventListener('click', (e) => {
            if (e.target.id === 'largeCameraModal') {
                this.closeLargeCameraModal();
            }
        });
        
        // Large camera actions
        document.getElementById('muteLargeCameraBtn')?.addEventListener('click', () => {
            this.toggleLargeCameraAudio();
        });
        
        document.getElementById('pinLargeCameraBtn')?.addEventListener('click', () => {
            this.pinAsMainSpeaker();
        });
        
        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.closeLargeCameraModal();
            }
        });
    }
    
    async connectToRoom() {
        try {
            this.ws = new WebSocketManager();
            
            // Setup WebSocket event listeners
            this.ws.on('connected', () => {
                console.log('Connected to camera view server');
                this.rejoinRoom();
            });
            
            this.ws.on('camera-offer', (data) => this.handleCameraOffer(data));
            this.ws.on('camera-answer', (data) => this.handleCameraAnswer(data));
            this.ws.on('camera-ice', (data) => this.handleCameraIce(data));
            this.ws.on('camera-status', (data) => this.handleCameraStatusUpdate(data));
            this.ws.on('mic-status', (data) => this.handleMicStatusUpdate(data));
            this.ws.on('participant-joined', (data) => this.onParticipantJoined(data));
            this.ws.on('participant-left', (data) => this.onParticipantLeft(data));
            
            await this.ws.connect();
            
        } catch (error) {
            console.error('Failed to connect:', error);
            this.showError('Failed to connect to room');
        }
    }
    
    rejoinRoom() {
        // Rejoin the room as camera view
        this.ws.send({
            type: 'rejoin-room',
            roomCode: this.roomData.roomCode,
            userId: this.roomData.userId,
            userName: this.roomData.userName,
            role: this.roomData.role,
            viewType: 'camera-view'
        });
        
        this.isConnected = true;
        
        // Hide loading after connection
        setTimeout(() => {
            document.getElementById('cameraLoadingOverlay').style.display = 'none';
        }, 1000);
    }
    
    async initializeCamera() {
        if (this.roomData.isCameraOn) {
            await this.startCamera();
        }
        
        this.updateCameraControls();
    }
    
    async startCamera() {
        try {
            const constraints = {
                video: {
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                },
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true
                }
            };
            
            this.localCameraStream = await navigator.mediaDevices.getUserMedia(constraints);
            this.addCameraFeed(this.roomData.userId, this.roomData.userName, this.localCameraStream, true);
            
            // Create peer connections for existing participants
            this.participants.forEach((participant, userId) => {
                if (userId !== this.roomData.userId) {
                    this.createCameraPeerConnection(userId);
                }
            });
            
            console.log('Camera started in camera view');
            
        } catch (error) {
            console.error('Failed to start camera:', error);
            Utils.showToast('Failed to access camera', 'error');
        }
    }
    
    toggleCamera() {
        const btn = document.getElementById('toggleCameraBtn');
        const icon = btn.querySelector('i');
        
        if (!this.localCameraStream) {
            this.startCamera();
            btn.classList.add('active');
            icon.className = 'fas fa-video';
            this.roomData.isCameraOn = true;
            Utils.showToast('Camera turned on', 'success');
        } else {
            this.stopCamera();
            btn.classList.remove('active');
            btn.classList.add('disabled');
            icon.className = 'fas fa-video-slash';
            this.roomData.isCameraOn = false;
            Utils.showToast('Camera turned off', 'info');
        }
        
        this.broadcastCameraStatus();
        this.updateUI();
    }
    
    toggleMicrophone() {
        if (!this.localCameraStream) {
            Utils.showToast('Please turn on camera first', 'warning');
            return;
        }
        
        const btn = document.getElementById('toggleMicBtn');
        const icon = btn.querySelector('i');
        const audioTrack = this.localCameraStream.getAudioTracks()[0];
        
        if (audioTrack) {
            this.roomData.isMicOn = !this.roomData.isMicOn;
            audioTrack.enabled = this.roomData.isMicOn;
            
            if (this.roomData.isMicOn) {
                btn.classList.add('active');
                btn.classList.remove('disabled');
                icon.className = 'fas fa-microphone';
                Utils.showToast('Microphone unmuted', 'success');
            } else {
                btn.classList.remove('active');
                btn.classList.add('disabled');
                icon.className = 'fas fa-microphone-slash';
                Utils.showToast('Microphone muted', 'info');
            }
            
            this.broadcastMicStatus();
        }
    }
    
    stopCamera() {
        if (this.localCameraStream) {
            this.localCameraStream.getTracks().forEach(track => track.stop());
            this.localCameraStream = null;
            this.removeCameraFeed(this.roomData.userId);
        }
        
        // Close camera peer connections
        this.cameraPeers.forEach(pc => pc.close());
        this.cameraPeers.clear();
    }
    
    switchView(viewType) {
        this.currentView = viewType;
        
        // Update buttons
        document.querySelectorAll('.view-btn').forEach(btn => btn.classList.remove('active'));
        document.getElementById(`${viewType}ViewBtn`).classList.add('active');
        
        // Toggle containers
        document.getElementById('cameraGridContainer').style.display = viewType === 'grid' ? 'block' : 'none';
        document.getElementById('speakerViewContainer').style.display = viewType === 'speaker' ? 'block' : 'none';
        
        if (viewType === 'speaker') {
            this.setupSpeakerView();
        }
        
        this.updateUI();
    }
    
    setupSpeakerView() {
        // Set main speaker (first available camera or selected)
        if (!this.selectedSpeaker && this.cameraFeeds.size > 0) {
            this.selectedSpeaker = this.cameraFeeds.keys().next().value;
        }
        
        if (this.selectedSpeaker) {
            const stream = this.cameraFeeds.get(this.selectedSpeaker);
            const participant = this.participants.get(this.selectedSpeaker);
            
            const mainVideo = document.getElementById('mainSpeakerVideo');
            const nameEl = document.getElementById('mainSpeakerName');
            
            mainVideo.srcObject = stream;
            nameEl.textContent = this.selectedSpeaker === this.roomData.userId ? 'You' : 
                (participant?.userName || participant?.name || 'Unknown User');
        }
        
        // Update participants strip
        this.updateParticipantsStrip();
    }
    
    updateParticipantsStrip() {
        const strip = document.getElementById('participantsStrip');
        strip.innerHTML = '';
        
        this.cameraFeeds.forEach((stream, userId) => {
            if (userId === this.selectedSpeaker) return; // Skip main speaker
            
            const participant = this.participants.get(userId);
            const miniElement = document.createElement('div');
            miniElement.className = 'participant-mini';
            miniElement.dataset.userId = userId;
            
            miniElement.innerHTML = `
                <video autoplay ${userId === this.roomData.userId ? 'muted' : ''}></video>
                <div class="mini-overlay">
                    ${userId === this.roomData.userId ? 'You' : (participant?.userName || participant?.name || 'User')}
                </div>
            `;
            
            const video = miniElement.querySelector('video');
            video.srcObject = stream;
            
            // Click to make main speaker
            miniElement.addEventListener('click', () => {
                this.selectedSpeaker = userId;
                this.setupSpeakerView();
                
                // Update active state
                document.querySelectorAll('.participant-mini').forEach(el => el.classList.remove('active'));
                miniElement.classList.add('active');
            });
            
            strip.appendChild(miniElement);
        });
    }
    
    addCameraFeed(userId, userName, stream, isLocal = false) {
        this.cameraFeeds.set(userId, stream);
        
        if (this.currentView === 'grid') {
            this.addToGridView(userId, userName, stream, isLocal);
        } else if (this.currentView === 'speaker') {
            if (!this.selectedSpeaker) {
                this.selectedSpeaker = userId;
                this.setupSpeakerView();
            } else {
                this.updateParticipantsStrip();
            }
        }
        
        this.updateUI();
        console.log(`Camera feed added for ${userName}`);
    }
    
    addToGridView(userId, userName, stream, isLocal = false) {
        const gridView = document.getElementById('cameraGridView');
        
        // Remove existing feed if any
        const existingFeed = document.getElementById(`camera-large-${userId}`);
        if (existingFeed) {
            existingFeed.remove();
        }
        
        const feedElement = document.createElement('div');
        feedElement.className = 'camera-feed-large';
        feedElement.id = `camera-large-${userId}`;
        feedElement.dataset.userId = userId;
        
        if (isLocal) {
            feedElement.classList.add('local');
        }
        
        feedElement.innerHTML = `
            <video autoplay ${isLocal ? 'muted' : ''}></video>
            <div class="feed-overlay">
                <div class="user-info">
                    <div class="user-avatar">${this.getInitials(userName)}</div>
                    <div class="user-details">
                        <h4>${isLocal ? 'You' : userName}</h4>
                        <span>${isLocal ? 'Local Camera' : 'Remote Camera'}</span>
                    </div>
                </div>
                <div class="feed-controls">
                    <div class="status-icon ${isLocal && this.roomData.isCameraOn ? 'active' : ''}" id="camera-status-${userId}">
                        <i class="fas fa-video"></i>
                    </div>
                    <div class="status-icon ${isLocal && this.roomData.isMicOn ? 'active' : ''}" id="mic-status-${userId}">
                        <i class="fas fa-microphone"></i>
                    </div>
                </div>
            </div>
        `;
        
        const video = feedElement.querySelector('video');
        video.srcObject = stream;
        
        // Add speaking detection
        this.addSpeakingDetection(feedElement, stream);
        
        // Click to expand in modal
        feedElement.addEventListener('click', () => {
            this.showLargeCameraModal(userId, userName, stream, isLocal);
        });
        
        gridView.appendChild(feedElement);
        this.updateGridLayout();
    }
    
    showLargeCameraModal(userId, userName, stream, isLocal = false) {
        const modal = document.getElementById('largeCameraModal');
        const video = document.getElementById('largeCameraVideo');
        const nameEl = document.getElementById('largeCameraUserName');
        const displayNameEl = document.getElementById('largeCameraDisplayName');
        
        // Set content
        video.srcObject = stream;
        video.muted = isLocal; // Mute local to prevent echo
        nameEl.textContent = `${isLocal ? 'Your' : userName + "'s"} Camera`;
        displayNameEl.textContent = isLocal ? 'You' : userName;
        
        // Update status indicators
        const participant = this.participants.get(userId) || {};
        const videoStatus = document.getElementById('largeCameraVideoStatus');
        const micStatus = document.getElementById('largeCameraMicStatus');
        
        if (isLocal) {
            videoStatus.className = this.roomData.isCameraOn ? 'fas fa-video' : 'fas fa-video-slash';
            micStatus.className = this.roomData.isMicOn ? 'fas fa-microphone' : 'fas fa-microphone-slash';
        } else {
            videoStatus.className = participant.cameraOn ? 'fas fa-video' : 'fas fa-video-slash';
            micStatus.className = participant.micOn ? 'fas fa-microphone' : 'fas fa-microphone-slash';
        }
        
        // Store current modal data
        modal.dataset.userId = userId;
        modal.dataset.isLocal = isLocal.toString();
        
        // Show modal
        modal.style.display = 'flex';
        setTimeout(() => modal.classList.add('active'), 10);
    }
    
    closeLargeCameraModal() {
        const modal = document.getElementById('largeCameraModal');
        modal.classList.remove('active');
        setTimeout(() => {
            modal.style.display = 'none';
            // Stop video
            const video = document.getElementById('largeCameraVideo');
            video.srcObject = null;
        }, 300);
    }
    
    toggleLargeCameraAudio() {
        const modal = document.getElementById('largeCameraModal');
        const video = document.getElementById('largeCameraVideo');
        const btn = document.getElementById('muteLargeCameraBtn');
        const icon = btn.querySelector('i');
        
        video.muted = !video.muted;
        
        if (video.muted) {
            icon.className = 'fas fa-volume-mute';
            btn.title = 'Unmute Audio';
            Utils.showToast('Audio muted', 'info');
        } else {
            icon.className = 'fas fa-volume-up';
            btn.title = 'Mute Audio';
            Utils.showToast('Audio unmuted', 'success');
        }
    }
    
    pinAsMainSpeaker() {
        const modal = document.getElementById('largeCameraModal');
        const userId = modal.dataset.userId;
        
        if (this.currentView !== 'speaker') {
            this.switchView('speaker');
        }
        
        this.selectedSpeaker = userId;
        this.setupSpeakerView();
        this.closeLargeCameraModal();
        
        Utils.showToast('Pinned as main speaker', 'success');
    }
    
    removeCameraFeed(userId) {
        this.cameraFeeds.delete(userId);
        
        const feedElement = document.getElementById(`camera-large-${userId}`);
        if (feedElement) {
            feedElement.remove();
        }
        
        // Update speaker if needed
        if (this.selectedSpeaker === userId) {
            this.selectedSpeaker = this.cameraFeeds.size > 0 ? 
                this.cameraFeeds.keys().next().value : null;
            
            if (this.currentView === 'speaker') {
                this.setupSpeakerView();
            }
        }
        
        this.updateGridLayout();
        this.updateUI();
    }
    
    updateGridLayout() {
        const gridView = document.getElementById('cameraGridView');
        const feedCount = this.cameraFeeds.size;
        
        // Remove all layout classes
        gridView.className = 'camera-grid-view';
        
        // Add appropriate layout class
        if (feedCount === 1) {
            gridView.classList.add('single');
        } else if (feedCount === 2) {
            gridView.classList.add('double');
        } else if (feedCount === 3) {
            gridView.classList.add('triple');
        } else if (feedCount === 4) {
            gridView.classList.add('quad');
        } else if (feedCount > 4) {
            gridView.classList.add('many');
        }
    }
    
    updateUI() {
        const activeCameras = this.cameraFeeds.size;
        document.getElementById('activeCamerasCount').textContent = activeCameras.toString();
        
        // Show/hide no cameras state
        const noCamerasState = document.getElementById('noCamerasState');
        const gridContainer = document.getElementById('cameraGridContainer');
        const speakerContainer = document.getElementById('speakerViewContainer');
        
        if (activeCameras === 0) {
            noCamerasState.style.display = 'flex';
            gridContainer.style.display = 'none';
            speakerContainer.style.display = 'none';
        } else {
            noCamerasState.style.display = 'none';
            
            if (this.currentView === 'grid') {
                gridContainer.style.display = 'block';
                speakerContainer.style.display = 'none';
            } else {
                gridContainer.style.display = 'none';
                speakerContainer.style.display = 'block';
            }
        }
    }
    
    updateCameraControls() {
        const cameraBtn = document.getElementById('toggleCameraBtn');
        const micBtn = document.getElementById('toggleMicBtn');
        
        if (this.roomData.isCameraOn) {
            cameraBtn.classList.add('active');
            cameraBtn.classList.remove('disabled');
            cameraBtn.querySelector('i').className = 'fas fa-video';
        } else {
            cameraBtn.classList.remove('active');
            cameraBtn.classList.add('disabled');
            cameraBtn.querySelector('i').className = 'fas fa-video-slash';
        }
        
        if (this.roomData.isMicOn) {
            micBtn.classList.add('active');
            micBtn.classList.remove('disabled');
            micBtn.querySelector('i').className = 'fas fa-microphone';
        } else {
            micBtn.classList.remove('active');
            micBtn.classList.add('disabled');
            micBtn.querySelector('i').className = 'fas fa-microphone-slash';
        }
    }
    
    // Speaking detection
    addSpeakingDetection(feedElement, stream) {
        try {
            const audioContext = new AudioContext();
            const source = audioContext.createMediaStreamSource(stream);
            const analyser = audioContext.createAnalyser();
            source.connect(analyser);
            
            analyser.fftSize = 256;
            const dataArray = new Uint8Array(analyser.frequencyBinCount);
            
            let isSpeaking = false;
            const speakingThreshold = 30;
            
            const checkAudio = () => {
                analyser.getByteFrequencyData(dataArray);
                const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
                
                if (average > speakingThreshold && !isSpeaking) {
                    isSpeaking = true;
                    feedElement.classList.add('speaking');
                } else if (average <= speakingThreshold && isSpeaking) {
                    isSpeaking = false;
                    feedElement.classList.remove('speaking');
                }
                
                if (stream.active) {
                    requestAnimationFrame(checkAudio);
                }
            };
            
            checkAudio();
            
        } catch (error) {
            console.warn('Speaking detection not available:', error);
        }
    }
    
    // WebRTC methods (simplified for camera view)
    async createCameraPeerConnection(userId) {
        const pc = new RTCPeerConnection({
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' }
            ]
        });
        
        // Add local camera stream
        if (this.localCameraStream) {
            this.localCameraStream.getTracks().forEach(track => {
                pc.addTrack(track, this.localCameraStream);
            });
        }
        
        // Handle remote stream
        pc.ontrack = (event) => {
            const [remoteStream] = event.streams;
            const participant = this.participants.get(userId);
            this.addCameraFeed(userId, participant?.userName || 'Unknown User', remoteStream);
        };
        
        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate && this.ws && this.isConnected) {
                this.ws.send({
                    type: 'camera-ice',
                    candidate: event.candidate,
                    targetUserId: userId,
                    roomCode: this.roomData.roomCode
                });
            }
        };
        
        this.cameraPeers.set(userId, pc);
        
        // Create offer
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        
        if (this.ws && this.isConnected) {
            this.ws.send({
                type: 'camera-offer',
                offer: offer,
                targetUserId: userId,
                roomCode: this.roomData.roomCode
            });
        }
        
        return pc;
    }
    
    async handleCameraOffer(data) {
        const pc = new RTCPeerConnection({
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' }
            ]
        });
        
        // Add local camera stream if available
        if (this.localCameraStream) {
            this.localCameraStream.getTracks().forEach(track => {
                pc.addTrack(track, this.localCameraStream);
            });
        }
        
        // Handle remote stream
        pc.ontrack = (event) => {
            const [remoteStream] = event.streams;
            const participant = this.participants.get(data.fromUserId);
            this.addCameraFeed(data.fromUserId, participant?.userName || 'Unknown User', remoteStream);
        };
        
        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate && this.ws && this.isConnected) {
                this.ws.send({
                    type: 'camera-ice',
                    candidate: event.candidate,
                    targetUserId: data.fromUserId,
                    roomCode: this.roomData.roomCode
                });
            }
        };
        
        this.cameraPeers.set(data.fromUserId, pc);
        
        await pc.setRemoteDescription(data.offer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        
        if (this.ws && this.isConnected) {
            this.ws.send({
                type: 'camera-answer',
                answer: answer,
                targetUserId: data.fromUserId,
                roomCode: this.roomData.roomCode
            });
        }
    }
    
    async handleCameraAnswer(data) {
        const pc = this.cameraPeers.get(data.fromUserId);
        if (pc) {
            await pc.setRemoteDescription(data.answer);
        }
    }
    
    async handleCameraIce(data) {
        const pc = this.cameraPeers.get(data.fromUserId);
        if (pc) {
            try {
                await pc.addIceCandidate(data.candidate);
            } catch (error) {
                console.warn('Error adding ICE candidate:', error);
            }
        }
    }
    
    // Event handlers
    onParticipantJoined(data) {
        this.participants.set(data.userId, data);
        console.log('Participant joined camera view:', data.userName);
    }
    
    onParticipantLeft(data) {
        this.participants.delete(data.userId);
        this.removeCameraFeed(data.userId);
        
        // Close peer connection
        const pc = this.cameraPeers.get(data.userId);
        if (pc) {
            pc.close();
            this.cameraPeers.delete(data.userId);
        }
        
        console.log('Participant left camera view:', data.userName);
    }
    
    handleCameraStatusUpdate(data) {
        const participant = this.participants.get(data.userId);
        if (participant) {
            participant.cameraOn = data.cameraOn;
            this.updateParticipantStatus(data.userId);
        }
    }
    
    handleMicStatusUpdate(data) {
        const participant = this.participants.get(data.userId);
        if (participant) {
            participant.micOn = data.micOn;
            this.updateParticipantStatus(data.userId);
        }
    }
    
    updateParticipantStatus(userId) {
        const cameraIcon = document.getElementById(`camera-status-${userId}`);
        const micIcon = document.getElementById(`mic-status-${userId}`);
        const participant = this.participants.get(userId);
        
        if (cameraIcon && participant) {
            if (participant.cameraOn) {
                cameraIcon.classList.add('active');
                cameraIcon.classList.remove('muted');
            } else {
                cameraIcon.classList.remove('active');
                cameraIcon.classList.add('muted');
            }
        }
        
        if (micIcon && participant) {
            if (participant.micOn) {
                micIcon.classList.add('active');
                micIcon.classList.remove('muted');
            } else {
                micIcon.classList.remove('active');
                micIcon.classList.add('muted');
            }
        }
    }
    
    // Utility methods
    getInitials(name) {
        if (!name) return '?';
        const names = name.trim().split(' ');
        if (names.length === 1) return names[0].charAt(0).toUpperCase();
        return (names[0].charAt(0) + names[names.length - 1].charAt(0)).toUpperCase();
    }
    
    goBackToRoom() {
        // Try to go back to parent window first
        if (window.opener && !window.opener.closed) {
            window.close();
        } else {
            // Fallback to navigate to room
            window.location.href = `room.html?code=${this.roomData.roomCode}&role=${this.roomData.role}&name=${encodeURIComponent(this.roomData.userName)}`;
        }
    }
    
    showError(message) {
        document.body.innerHTML = `
            <div style="display: flex; align-items: center; justify-content: center; height: 100vh; background: var(--bg-primary); color: var(--text-primary); text-align: center; font-family: 'Inter', sans-serif;">
                <div>
                    <i class="fas fa-exclamation-triangle" style="font-size: 3rem; color: var(--danger-color); margin-bottom: 1rem;"></i>
                    <h2>Error</h2>
                    <p style="margin-bottom: 2rem;">${message}</p>
                    <button onclick="window.close()" class="btn btn-primary" style="padding: 0.75rem 1.5rem; background: var(--primary-color); color: white; border: none; border-radius: 0.5rem; cursor: pointer;">Close Window</button>
                </div>
            </div>
        `;
    }
    
    broadcastCameraStatus() {
        if (this.ws && this.isConnected) {
            this.ws.send({
                type: 'camera-status',
                userId: this.roomData.userId,
                cameraOn: this.roomData.isCameraOn,
                roomCode: this.roomData.roomCode
            });
        }
    }
    
    broadcastMicStatus() {
        if (this.ws && this.isConnected) {
            this.ws.send({
                type: 'mic-status',
                userId: this.roomData.userId,
                micOn: this.roomData.isMicOn,
                roomCode: this.roomData.roomCode
            });
        }
    }
    
    // Cleanup
    cleanup() {
        // Stop camera
        if (this.localCameraStream) {
            this.localCameraStream.getTracks().forEach(track => track.stop());
        }
        
        // Close peer connections
        this.cameraPeers.forEach(pc => pc.close());
        this.cameraPeers.clear();
        this.cameraFeeds.clear();
        
        // Close WebSocket
        if (this.ws) {
            this.ws.disconnect();
        }
    }
}

// Initialize camera view when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new CameraView();
});

// Handle page unload
window.addEventListener('beforeunload', () => {
    if (window.cameraViewInstance) {
        window.cameraViewInstance.cleanup();
    }
});

// Store instance globally for cleanup
window.cameraViewInstance = null;
document.addEventListener('DOMContentLoaded', () => {
    window.cameraViewInstance = new CameraView();
});
