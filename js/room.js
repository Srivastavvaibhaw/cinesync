class MovieRoom {
    constructor() {
        this.roomCode = null;
        this.role = null; // 'host' or 'guest'
        this.userName = null;
        this.userId = null;
        this.ws = null;
        this.localStream = null;
        this.localCameraStream = null;
        this.peers = new Map();
        this.cameraPeers = new Map(); // Separate connections for cameras
        this.participants = new Map();
        this.cameraFeeds = new Map();
        this.isScreenSharing = false;
        this.isCameraOn = false;
        this.isMicOn = true;
        this.pendingJoinRequests = [];
        this.chatMessages = [];
        this.availableDevices = {
            cameras: [],
            microphones: []
        };
        
        this.init();
    }
    
    async init() {
        // Parse URL parameters
        const params = Utils.getUrlParams();
        this.roomCode = params.code;
        this.role = params.role;
        this.userName = params.name;
        this.userId = Utils.generateUUID();
        
        if (!this.roomCode || !this.role || !this.userName) {
            Utils.showToast('Invalid room parameters. Redirecting to home...', 'error');
            setTimeout(() => window.location.href = 'index.html', 2000);
            return;
        }
        
        this.setupUI();
        this.setupEventListeners();
        await this.initializeMediaDevices();
        await this.connectToRoom();
    }
    
    setupUI() {
        // Update room information
        document.getElementById('roomCode').textContent = this.roomCode;
        document.getElementById('roomTitle').textContent = this.role === 'host' ? 'Your Movie Room' : 'Joining Room';
        
        // Show/hide host controls
        const hostControls = document.getElementById('hostControls');
        if (this.role === 'host') {
            hostControls.style.display = 'flex';
        } else {
            hostControls.style.display = 'none';
            document.getElementById('waitingMessage').textContent = 'Waiting for host approval...';
        }
        
        // Add self to participants
        this.addParticipant({
            userId: this.userId,
            name: this.userName,
            role: this.role,
            isHost: this.role === 'host',
            cameraOn: false,
            micOn: true
        });
    }
    
    // Initialize camera and microphone devices
    async initializeMediaDevices() {
        try {
            // Request permissions first
            const tempStream = await navigator.mediaDevices.getUserMedia({ 
                video: true, 
                audio: true 
            });
            tempStream.getTracks().forEach(track => track.stop());
            
            // Enumerate devices
            await this.enumerateDevices();
            Utils.showToast('Camera and microphone permissions granted', 'success');
            
        } catch (error) {
            console.error('Error initializing media devices:', error);
            Utils.showToast('Camera/microphone access denied. Some features may not work.', 'warning');
        }
    }
    
    async enumerateDevices() {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            
            this.availableDevices.cameras = devices.filter(device => 
                device.kind === 'videoinput' && device.deviceId
            );
            
            this.availableDevices.microphones = devices.filter(device => 
                device.kind === 'audioinput' && device.deviceId
            );
            
            console.log('Available cameras:', this.availableDevices.cameras.length);
            console.log('Available microphones:', this.availableDevices.microphones.length);
            
        } catch (error) {
            console.error('Error enumerating devices:', error);
        }
    }
    
    setupEventListeners() {
        // Existing event listeners
        this.setupOriginalEventListeners();
        
        // Camera-specific event listeners
        document.getElementById('toggleCameraBtn')?.addEventListener('click', () => this.toggleCamera());
        document.getElementById('toggleMicBtn')?.addEventListener('click', () => this.toggleMicrophone());
        document.getElementById('toggleCameraSidebar')?.addEventListener('click', () => this.toggleCameraSidebar());
        document.getElementById('closeCameraSidebar')?.addEventListener('click', () => this.closeCameraSidebar());
    }
    
    setupOriginalEventListeners() {
        // Host controls
        document.getElementById('startSharingBtn')?.addEventListener('click', () => this.startScreenShare());
        document.getElementById('stopSharingBtn')?.addEventListener('click', () => this.stopScreenShare());
        document.getElementById('muteBtn')?.addEventListener('click', () => this.toggleMute());
        
        // Room controls
        document.getElementById('inviteBtn')?.addEventListener('click', () => this.showInviteModal());
        document.getElementById('leaveRoomBtn')?.addEventListener('click', () => this.showLeaveModal());
        
        // Chat
        document.getElementById('chatInput')?.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.sendMessage();
            }
        });
        document.getElementById('sendChatBtn')?.addEventListener('click', () => this.sendMessage());
        
        // Emoji picker
        document.getElementById('emojiToggle')?.addEventListener('click', () => this.toggleEmojiPicker());
        document.querySelectorAll('.emoji').forEach(emoji => {
            emoji.addEventListener('click', (e) => this.insertEmoji(e.target.dataset.emoji));
        });
        
        // Join request modal
        document.getElementById('acceptRequest')?.addEventListener('click', () => this.handleJoinRequest(true));
        document.getElementById('declineRequest')?.addEventListener('click', () => this.handleJoinRequest(false));
        
        // Invite modal
        document.getElementById('closeInviteModal')?.addEventListener('click', () => Utils.hideModal('inviteModal'));
        document.getElementById('copyCodeBtn')?.addEventListener('click', () => this.copyRoomCode());
        document.getElementById('copyLinkBtn')?.addEventListener('click', () => this.copyRoomLink());
        
        // Social sharing
        document.getElementById('shareWhatsApp')?.addEventListener('click', () => this.shareOnWhatsApp());
        document.getElementById('shareTelegram')?.addEventListener('click', () => this.shareOnTelegram());
        document.getElementById('shareEmail')?.addEventListener('click', () => this.shareViaEmail());
        
        // Leave modal
        document.getElementById('cancelLeave')?.addEventListener('click', () => Utils.hideModal('leaveModal'));
        document.getElementById('confirmLeave')?.addEventListener('click', () => this.leaveRoom());
        
        // Video controls
        document.getElementById('fullscreenBtn')?.addEventListener('click', () => this.toggleFullscreen());
        document.getElementById('volumeSlider')?.addEventListener('input', (e) => this.setVolume(e.target.value));
        
        // Clear chat
        document.getElementById('clearChatBtn')?.addEventListener('click', () => this.clearChat());
        
        // Handle window beforeunload
        window.addEventListener('beforeunload', () => {
            this.cleanup();
        });
    }
    
    async connectToRoom() {
        Utils.showLoading('Connecting to room...');
        
        try {
            // Initialize WebSocket connection
            this.ws = new WebSocketManager();
            
            // Setup WebSocket event listeners
            this.ws.on('connected', () => {
                console.log('Connected to signaling server');
                this.joinRoom();
            });
            
            this.ws.on('disconnected', () => {
                this.updateConnectionStatus('disconnected');
                Utils.showToast('Connection lost. Attempting to reconnect...', 'error');
            });
            
            this.ws.on('room-joined', (data) => this.onRoomJoined(data));
            this.ws.on('join-request', (data) => this.onJoinRequest(data));
            this.ws.on('join-approved', (data) => this.onJoinApproved(data));
            this.ws.on('join-declined', (data) => this.onJoinDeclined(data));
            this.ws.on('participant-joined', (data) => this.onParticipantJoined(data));
            this.ws.on('participant-left', (data) => this.onParticipantLeft(data));
            
            // Screen sharing WebRTC
            this.ws.on('webrtc-offer', (data) => this.handleWebRTCOffer(data));
            this.ws.on('webrtc-answer', (data) => this.handleWebRTCAnswer(data));
            this.ws.on('webrtc-ice', (data) => this.handleWebRTCIce(data));
            
            // Camera WebRTC
            this.ws.on('camera-offer', (data) => this.handleCameraOffer(data));
            this.ws.on('camera-answer', (data) => this.handleCameraAnswer(data));
            this.ws.on('camera-ice', (data) => this.handleCameraIce(data));
            
            // Camera status updates
            this.ws.on('camera-status', (data) => this.handleCameraStatusUpdate(data));
            this.ws.on('mic-status', (data) => this.handleMicStatusUpdate(data));
            
            // Host camera control
            this.ws.on('host-camera-request', (data) => this.handleHostCameraRequest(data));
            this.ws.on('camera-permission-response', (data) => this.handleCameraPermissionResponse(data));
            
            this.ws.on('chat-message', (data) => this.onChatMessage(data));
            this.ws.on('room-closed', (data) => this.onRoomClosed(data));
            
            // Connect to WebSocket server
            await this.ws.connect();
            
        } catch (error) {
            console.error('Failed to connect to room:', error);
            Utils.hideLoading();
            Utils.showToast('Failed to connect to room. Please try again.', 'error');
            setTimeout(() => window.location.href = 'index.html', 3000);
        }
    }
    
    joinRoom() {
        const joinData = {
            type: 'join-room',
            roomCode: this.roomCode,
            userId: this.userId,
            userName: this.userName,
            role: this.role
        };
        
        this.ws.send(joinData);
    }
    
    onRoomJoined(data) {
        console.log('Successfully joined room:', data);
        Utils.hideLoading();
        this.updateConnectionStatus('connected');
        
        // Load existing participants
        if (data.participants) {
            data.participants.forEach(participant => {
                if (participant.userId !== this.userId) {
                    this.addParticipant(participant);
                }
            });
        }
        
        // Load chat history
        if (data.chatHistory) {
            data.chatHistory.forEach(message => {
                this.displayChatMessage(message, false);
            });
        }
        
        if (this.role === 'guest') {
            document.getElementById('waitingMessage').textContent = 'Connected! Waiting for host to start sharing...';
        }
    }
    
    onJoinRequest(data) {
        if (this.role !== 'host') return;
        
        // Store pending request
        this.pendingJoinRequests.push(data);
        
        // Show join request modal
        document.getElementById('requesterName').textContent = data.userName;
        document.getElementById('requestTime').textContent = 'Just now';
        Utils.showModal('joinRequestModal');
    }
    
    handleJoinRequest(approved) {
        if (this.pendingJoinRequests.length === 0) return;
        
        const request = this.pendingJoinRequests.shift();
        
        const response = {
            type: 'join-response',
            requestId: request.requestId,
            approved: approved,
            roomCode: this.roomCode
        };
        
        this.ws.send(response);
        Utils.hideModal('joinRequestModal');
        
        if (approved) {
            Utils.showToast(`${request.userName} joined the room`, 'success');
        }
        
        // Process next request if any
        if (this.pendingJoinRequests.length > 0) {
            setTimeout(() => this.onJoinRequest(this.pendingJoinRequests[0]), 1000);
        }
    }
    
    onJoinApproved(data) {
        console.log('Join request approved');
        document.getElementById('waitingMessage').textContent = 'Welcome! Waiting for host to start sharing...';
        Utils.showToast('Welcome to the movie room!', 'success');
    }
    
    onJoinDeclined(data) {
        console.log('Join request declined');
        Utils.showToast('Your request to join was declined', 'error');
        setTimeout(() => window.location.href = 'index.html', 2000);
    }
    
    onParticipantJoined(data) {
        console.log('Participant joined:', data);
        this.addParticipant(data);
        
        // If we're the host, create WebRTC connection
        if (this.role === 'host' && this.isScreenSharing) {
            this.createPeerConnection(data.userId);
        }
        
        Utils.showToast(`${data.userName} joined`, 'success');
    }
    
    onParticipantLeft(data) {
        console.log('Participant left:', data);
        this.removeParticipant(data.userId);
        
        // Close peer connections
        if (this.peers.has(data.userId)) {
            this.peers.get(data.userId).close();
            this.peers.delete(data.userId);
        }
        
        if (this.cameraPeers.has(data.userId)) {
            this.cameraPeers.get(data.userId).close();
            this.cameraPeers.delete(data.userId);
        }
        
        // Remove camera feed
        this.removeCameraFeed(data.userId);
        
        Utils.showToast(`${data.userName} left`, 'info');
    }
    
    addParticipant(participant) {
        this.participants.set(participant.userId, participant);
        
        const participantsList = document.getElementById('participantsList');
        const participantElement = document.createElement('div');
        participantElement.className = 'participant-item';
        participantElement.id = `participant-${participant.userId}`;
        
        const initials = Utils.getInitials(participant.userName || participant.name);
        const avatarColor = Utils.getAvatarColor(participant.userName || participant.name);
        
        participantElement.innerHTML = `
            <div class="participant-avatar" style="background: ${avatarColor}">
                ${initials}
            </div>
            <div class="participant-info">
                <div class="participant-name">${participant.userName || participant.name}</div>
                <div class="participant-status ${participant.isHost ? 'host' : ''}">${participant.isHost ? 'Host' : 'Guest'}</div>
            </div>
            <div class="participant-controls">
                ${this.role === 'host' && !participant.isHost ? `
                    <button class="icon-btn camera-control" data-user-id="${participant.userId}" title="Request Camera">
                        <i class="fas fa-video"></i>
                    </button>
                    <button class="icon-btn mic-control" data-user-id="${participant.userId}" title="Request Microphone">
                        <i class="fas fa-microphone"></i>
                    </button>
                ` : ''}
            </div>
        `;
        
        participantsList.appendChild(participantElement);
        
        // Add host control event listeners
        if (this.role === 'host' && !participant.isHost) {
            const cameraControl = participantElement.querySelector('.camera-control');
            const micControl = participantElement.querySelector('.mic-control');
            
            cameraControl?.addEventListener('click', () => this.requestUserCamera(participant.userId));
            micControl?.addEventListener('click', () => this.requestUserMicrophone(participant.userId));
        }
        
        this.updateParticipantCount();
    }
    
    removeParticipant(userId) {
        this.participants.delete(userId);
        
        const participantElement = document.getElementById(`participant-${userId}`);
        if (participantElement) {
            participantElement.remove();
        }
        
        this.updateParticipantCount();
    }
    
    updateParticipantCount() {
        const count = this.participants.size;
        document.getElementById('participantCount').textContent = count.toString();
        
        // Update camera count
        const activeCameras = Array.from(this.participants.values()).filter(p => p.cameraOn).length;
        document.getElementById('cameraCount').textContent = activeCameras.toString();
        document.getElementById('activeCameraCount').textContent = activeCameras.toString();
    }
    
    // =============== CAMERA FUNCTIONALITY ===============
    
    // Toggle user's own camera
    async toggleCamera() {
        const toggleBtn = document.getElementById('toggleCameraBtn');
        const btnText = toggleBtn.querySelector('.btn-text');
        const icon = toggleBtn.querySelector('i');
        
        try {
            if (!this.isCameraOn) {
                await this.startCamera();
                this.isCameraOn = true;
                toggleBtn.classList.add('active');
                toggleBtn.classList.remove('disabled');
                if (btnText) btnText.textContent = 'Camera On';
                icon.className = 'fas fa-video';
                Utils.showToast('Camera turned on', 'success');
            } else {
                this.stopCamera();
                this.isCameraOn = false;
                toggleBtn.classList.remove('active');
                toggleBtn.classList.add('disabled');
                if (btnText) btnText.textContent = 'Camera Off';
                icon.className = 'fas fa-video-slash';
                Utils.showToast('Camera turned off', 'info');
            }
            
            // Update participant status
            const selfParticipant = this.participants.get(this.userId);
            if (selfParticipant) {
                selfParticipant.cameraOn = this.isCameraOn;
            }
            
            this.updateParticipantCount();
            this.broadcastCameraStatus();
            
        } catch (error) {
            console.error('Error toggling camera:', error);
            Utils.showToast('Failed to toggle camera. Check permissions.', 'error');
        }
    }
    
    // Start camera stream
    async startCamera(deviceId = null) {
        try {
            const constraints = {
                video: {
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                    frameRate: { ideal: 30 }
                },
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            };
            
            if (deviceId) {
                constraints.video.deviceId = { exact: deviceId };
            }
            
            // Stop existing camera stream
            if (this.localCameraStream) {
                this.localCameraStream.getTracks().forEach(track => track.stop());
            }
            
            // Get new camera stream
            this.localCameraStream = await navigator.mediaDevices.getUserMedia(constraints);
            
            // Add to UI
            this.addLocalCameraFeed();
            
            // Create camera peer connections for existing participants
            this.participants.forEach((participant, userId) => {
                if (userId !== this.userId) {
                    this.createCameraPeerConnection(userId);
                }
            });
            
            console.log('Camera started successfully');
            return this.localCameraStream;
            
        } catch (error) {
            console.error('Error starting camera:', error);
            throw error;
        }
    }
    
    // Stop camera stream
    stopCamera() {
        if (this.localCameraStream) {
            this.localCameraStream.getTracks().forEach(track => track.stop());
            this.localCameraStream = null;
        }
        
        // Remove from UI
        this.removeLocalCameraFeed();
        
        // Close camera peer connections
        this.cameraPeers.forEach((pc, userId) => {
            pc.close();
        });
        this.cameraPeers.clear();
        
        console.log('Camera stopped');
    }
    
    // Toggle microphone
    async toggleMicrophone() {
        const toggleBtn = document.getElementById('toggleMicBtn');
        const btnText = toggleBtn.querySelector('.btn-text');
        const icon = toggleBtn.querySelector('i');
        
        if (this.localCameraStream) {
            const audioTrack = this.localCameraStream.getAudioTracks()[0];
            if (audioTrack) {
                this.isMicOn = !this.isMicOn;
                audioTrack.enabled = this.isMicOn;
                
                if (this.isMicOn) {
                    toggleBtn.classList.add('active');
                    toggleBtn.classList.remove('disabled');
                    if (btnText) btnText.textContent = 'Mic On';
                    icon.className = 'fas fa-microphone';
                    Utils.showToast('Microphone unmuted', 'success');
                } else {
                    toggleBtn.classList.remove('active');
                    toggleBtn.classList.add('disabled');
                    if (btnText) btnText.textContent = 'Mic Off';
                    icon.className = 'fas fa-microphone-slash';
                    Utils.showToast('Microphone muted', 'info');
                }
                
                // Update participant status
                const selfParticipant = this.participants.get(this.userId);
                if (selfParticipant) {
                    selfParticipant.micOn = this.isMicOn;
                }
                
                this.broadcastMicStatus();
            }
        } else {
            Utils.showToast('Please turn on camera first', 'warning');
        }
    }
    
    // Add local camera feed to UI
    addLocalCameraFeed() {
        if (!this.localCameraStream) return;
        
        const cameraGrid = document.getElementById('cameraGrid');
        const existingFeed = document.getElementById(`camera-${this.userId}`);
        
        if (existingFeed) {
            existingFeed.remove();
        }
        
        const cameraFeed = this.createCameraFeedElement(this.userId, this.userName, this.localCameraStream, true);
        cameraGrid.appendChild(cameraFeed);
        cameraGrid.style.display = 'grid';
        
        // Add to sidebar
        this.addCameraToSidebar(this.userId, this.userName, this.localCameraStream, true);
        
        console.log('Local camera feed added');
    }
    
    // Remove local camera feed
    removeLocalCameraFeed() {
        const cameraFeed = document.getElementById(`camera-${this.userId}`);
        const sidebarFeed = document.getElementById(`sidebar-camera-${this.userId}`);
        
        if (cameraFeed) cameraFeed.remove();
        if (sidebarFeed) sidebarFeed.remove();
        
        // Hide grid if empty
        const cameraGrid = document.getElementById('cameraGrid');
        if (cameraGrid.children.length === 0) {
            cameraGrid.style.display = 'none';
        }
    }
    
    // Create camera feed element
    createCameraFeedElement(userId, userName, stream, isLocal = false) {
        const feedElement = document.createElement('div');
        feedElement.className = 'camera-feed';
        feedElement.id = `camera-${userId}`;
        
        if (isLocal) {
            feedElement.classList.add('local-feed');
        }
        
        const video = document.createElement('video');
        video.autoplay = true;
        video.playsInline = true;
        video.muted = isLocal; // Mute local to prevent echo
        video.srcObject = stream;
        
        const overlay = document.createElement('div');
        overlay.className = 'camera-overlay';
        
        const userName_span = document.createElement('span');
        userName_span.className = 'user-name';
        userName_span.textContent = isLocal ? 'You' : userName;
        
        const controls = document.createElement('div');
        controls.className = 'camera-controls';
        
        // Mic indicator
        const micBtn = document.createElement('button');
        micBtn.className = 'camera-control-btn';
        micBtn.innerHTML = '<i class="fas fa-microphone"></i>';
        micBtn.title = 'Microphone';
        
        // Camera quality indicator
        const qualityIndicator = document.createElement('div');
        qualityIndicator.className = 'quality-indicator';
        qualityIndicator.innerHTML = '<i class="fas fa-signal"></i>';
        
        controls.appendChild(micBtn);
        controls.appendChild(qualityIndicator);
        
        overlay.appendChild(userName_span);
        overlay.appendChild(controls);
        
        feedElement.appendChild(video);
        feedElement.appendChild(overlay);
        
        // Add speaking detection
        this.addSpeakingDetection(feedElement, stream);
        
        return feedElement;
    }
    
    // Add camera to sidebar
    addCameraToSidebar(userId, userName, stream, isLocal = false) {
        const cameraFeeds = document.getElementById('cameraFeeds');
        const existingFeed = document.getElementById(`sidebar-camera-${userId}`);
        
        if (existingFeed) {
            existingFeed.remove();
        }
        
        const feedItem = document.createElement('div');
        feedItem.className = 'camera-feed-item';
        feedItem.id = `sidebar-camera-${userId}`;
        
        const video = document.createElement('video');
        video.autoplay = true;
        video.playsInline = true;
        video.muted = isLocal;
        video.srcObject = stream;
        
        const overlay = document.createElement('div');
        overlay.className = 'feed-overlay';
        
        const feedInfo = document.createElement('div');
        feedInfo.className = 'feed-info';
        
        const userInfo = document.createElement('div');
        userInfo.className = 'user-info';
        
        const avatar = document.createElement('div');
        avatar.className = 'user-avatar';
        avatar.textContent = Utils.getInitials(userName);
        avatar.style.background = Utils.getAvatarColor(userName);
        
        const name = document.createElement('span');
        name.textContent = isLocal ? 'You' : userName;
        
        userInfo.appendChild(avatar);
        userInfo.appendChild(name);
        
        const feedControls = document.createElement('div');
        feedControls.className = 'feed-controls';
        
        const micIndicator = document.createElement('i');
        micIndicator.className = 'fas fa-microphone';
        micIndicator.title = 'Microphone on';
        
        const camIndicator = document.createElement('i');
        camIndicator.className = 'fas fa-video';
        camIndicator.title = 'Camera on';
        
        feedControls.appendChild(micIndicator);
        feedControls.appendChild(camIndicator);
        
        feedInfo.appendChild(userInfo);
        feedInfo.appendChild(feedControls);
        overlay.appendChild(feedInfo);
        
        feedItem.appendChild(video);
        feedItem.appendChild(overlay);
        
        cameraFeeds.appendChild(feedItem);
        
        console.log(`Camera feed added to sidebar for ${userName}`);
    }
    
    // Add speaking detection
    addSpeakingDetection(feedElement, stream) {
        try {
            const audioContext = new AudioContext();
            const source = audioContext.createMediaStreamSource(stream);
            const analyser = audioContext.createAnalyser();
            source.connect(analyser);
            
            analyser.fftSize = 256;
            const dataArray = new Uint8Array(analyser.frequencyBinCount);
            
            let speakingThreshold = 30;
            let isSpeaking = false;
            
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
    
    // Create camera peer connection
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
            console.log('Received camera stream from:', userId);
            const [remoteStream] = event.streams;
            this.handleRemoteCameraStream(userId, remoteStream);
        };
        
        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate) {
                this.ws.send({
                    type: 'camera-ice',
                    candidate: event.candidate,
                    targetUserId: userId,
                    roomCode: this.roomCode
                });
            }
        };
        
        this.cameraPeers.set(userId, pc);
        
        // Create offer
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        
        this.ws.send({
            type: 'camera-offer',
            offer: offer,
            targetUserId: userId,
            roomCode: this.roomCode
        });
        
        return pc;
    }
    
    // Handle remote camera stream
    handleRemoteCameraStream(userId, stream) {
        const participant = this.participants.get(userId);
        if (!participant) return;
        
        this.cameraFeeds.set(userId, stream);
        
        // Add to camera grid
        const cameraGrid = document.getElementById('cameraGrid');
        const existingFeed = document.getElementById(`camera-${userId}`);
        
        if (existingFeed) {
            existingFeed.remove();
        }
        
        const cameraFeed = this.createCameraFeedElement(userId, participant.userName || participant.name, stream);
        cameraGrid.appendChild(cameraFeed);
        cameraGrid.style.display = 'grid';
        
        // Add to sidebar
        this.addCameraToSidebar(userId, participant.userName || participant.name, stream);
        
        this.updateParticipantCount();
        console.log('Remote camera feed added for:', participant.userName);
    }
    
    // Remove camera feed
    removeCameraFeed(userId) {
        const cameraFeed = document.getElementById(`camera-${userId}`);
        const sidebarFeed = document.getElementById(`sidebar-camera-${userId}`);
        
        if (cameraFeed) cameraFeed.remove();
        if (sidebarFeed) sidebarFeed.remove();
        
        this.cameraFeeds.delete(userId);
        
        // Hide grid if empty
        const cameraGrid = document.getElementById('cameraGrid');
        if (cameraGrid.children.length === 0) {
            cameraGrid.style.display = 'none';
        }
    }
    
    // Handle camera WebRTC offers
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
            this.handleRemoteCameraStream(data.fromUserId, remoteStream);
        };
        
        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate) {
                this.ws.send({
                    type: 'camera-ice',
                    candidate: event.candidate,
                    targetUserId: data.fromUserId,
                    roomCode: this.roomCode
                });
            }
        };
        
        this.cameraPeers.set(data.fromUserId, pc);
        
        await pc.setRemoteDescription(data.offer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        
        this.ws.send({
            type: 'camera-answer',
            answer: answer,
            targetUserId: data.fromUserId,
            roomCode: this.roomCode
        });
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
            await pc.addIceCandidate(data.candidate);
        }
    }
    
    // =============== HOST CAMERA CONTROL ===============
    
    // Host requests user to turn on camera
    requestUserCamera(userId) {
        const participant = this.participants.get(userId);
        if (!participant) return;
        
        this.ws.send({
            type: 'host-camera-request',
            targetUserId: userId,
            roomCode: this.roomCode,
            requestType: 'camera',
            hostName: this.userName
        });
        
        Utils.showToast(`Requested ${participant.userName || participant.name} to turn on camera`, 'info');
    }
    
    // Host requests user to turn on microphone
    requestUserMicrophone(userId) {
        const participant = this.participants.get(userId);
        if (!participant) return;
        
        this.ws.send({
            type: 'host-camera-request',
            targetUserId: userId,
            roomCode: this.roomCode,
            requestType: 'microphone',
            hostName: this.userName
        });
        
        Utils.showToast(`Requested ${participant.userName || participant.name} to turn on microphone`, 'info');
    }
    
    // Handle host camera request (for guests)
    handleHostCameraRequest(data) {
        if (this.role === 'host') return;
        
        const requestType = data.requestType === 'camera' ? 'camera' : 'microphone';
        const message = `${data.hostName} is requesting you to turn on your ${requestType}. Allow?`;
        
        if (confirm(message)) {
            // User accepted
            this.ws.send({
                type: 'camera-permission-response',
                targetUserId: data.fromUserId,
                roomCode: this.roomCode,
                requestType: data.requestType,
                granted: true
            });
            
            // Automatically turn on the requested device
            if (data.requestType === 'camera' && !this.isCameraOn) {
                this.toggleCamera();
            } else if (data.requestType === 'microphone' && !this.isMicOn) {
                this.toggleMicrophone();
            }
            
        } else {
            // User declined
            this.ws.send({
                type: 'camera-permission-response',
                targetUserId: data.fromUserId,
                roomCode: this.roomCode,
                requestType: data.requestType,
                granted: false
            });
        }
    }
    
    // Handle camera permission response (for host)
    handleCameraPermissionResponse(data) {
        if (this.role !== 'host') return;
        
        const participant = this.participants.get(data.fromUserId);
        const participantName = participant?.userName || participant?.name || 'User';
        
        const deviceType = data.requestType === 'camera' ? 'camera' : 'microphone';
        
        if (data.granted) {
            Utils.showToast(`${participantName} accepted your ${deviceType} request`, 'success');
        } else {
            Utils.showToast(`${participantName} declined your ${deviceType} request`, 'warning');
        }
    }
    
    // Handle camera status updates
    handleCameraStatusUpdate(data) {
        const participant = this.participants.get(data.userId);
        if (participant) {
            participant.cameraOn = data.cameraOn;
            this.updateParticipantIndicators(data.userId);
        }
    }
    
    handleMicStatusUpdate(data) {
        const participant = this.participants.get(data.userId);
        if (participant) {
            participant.micOn = data.micOn;
            this.updateParticipantIndicators(data.userId);
        }
    }
    
    // Update participant indicators
    updateParticipantIndicators(userId) {
        const participant = this.participants.get(userId);
        if (!participant) return;
        
        const participantElement = document.getElementById(`participant-${userId}`);
        if (participantElement) {
            if (participant.cameraOn) {
                participantElement.classList.add('has-camera');
            } else {
                participantElement.classList.remove('has-camera');
            }
            
            if (participant.micOn) {
                participantElement.classList.add('has-mic');
            } else {
                participantElement.classList.remove('has-mic');
            }
        }
        
        // Update camera feed indicators
        const cameraFeed = document.getElementById(`camera-${userId}`);
        if (cameraFeed) {
            const micBtn = cameraFeed.querySelector('.camera-control-btn');
            if (micBtn) {
                if (participant.micOn) {
                    micBtn.classList.remove('muted');
                    micBtn.querySelector('i').className = 'fas fa-microphone';
                } else {
                    micBtn.classList.add('muted');
                    micBtn.querySelector('i').className = 'fas fa-microphone-slash';
                }
            }
        }
        
        this.updateParticipantCount();
    }
    
    // Broadcast camera/mic status
    broadcastCameraStatus() {
        this.ws.send({
            type: 'camera-status',
            userId: this.userId,
            cameraOn: this.isCameraOn,
            roomCode: this.roomCode
        });
    }
    
    broadcastMicStatus() {
        this.ws.send({
            type: 'mic-status',
            userId: this.userId,
            micOn: this.isMicOn,
            roomCode: this.roomCode
        });
    }
    
    // Camera sidebar controls
    toggleCameraSidebar() {
        const sidebar = document.getElementById('cameraSidebar');
        if (sidebar.style.display === 'none' || !sidebar.style.display) {
            sidebar.style.display = 'block';
            sidebar.classList.add('active');
        } else {
            sidebar.style.display = 'none';
            sidebar.classList.remove('active');
        }
    }
    
    closeCameraSidebar() {
        const sidebar = document.getElementById('cameraSidebar');
        sidebar.style.display = 'none';
        sidebar.classList.remove('active');
    }
    
    // =============== EXISTING FUNCTIONALITY ===============
    
    async startScreenShare() {
        try {
            Utils.showLoading('Starting screen share...');
            
            this.localStream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                    cursor: 'always',
                    displaySurface: 'monitor'
                },
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });
            
            const screenView = document.getElementById('screenView');
            screenView.srcObject = this.localStream;
            screenView.muted = true;
            
            document.getElementById('noVideoState').style.display = 'none';
            document.getElementById('startSharingBtn').style.display = 'none';
            document.getElementById('stopSharingBtn').style.display = 'inline-flex';
            
            this.isScreenSharing = true;
            
            this.localStream.getVideoTracks()[0].addEventListener('ended', () => {
                this.stopScreenShare();
            });
            
            this.participants.forEach((participant, userId) => {
                if (participant.role === 'guest') {
                    this.createPeerConnection(userId);
                }
            });
            
            Utils.hideLoading();
            Utils.showToast('Screen sharing started!', 'success');
            
        } catch (error) {
            console.error('Error starting screen share:', error);
            Utils.hideLoading();
            
            let errorMessage = 'Failed to start screen sharing. ';
            if (error.name === 'NotAllowedError') {
                errorMessage += 'Please allow screen sharing permission.';
            } else if (error.name === 'NotFoundError') {
                errorMessage += 'No screen sharing source available.';
            } else {
                errorMessage += 'Please try again.';
            }
            
            Utils.showToast(errorMessage, 'error');
        }
    }
    
    stopScreenShare() {
        if (this.localStream) {
            this.localStream.getTracks().forEach(track => track.stop());
            this.localStream = null;
        }
        
        document.getElementById('screenView').srcObject = null;
        document.getElementById('noVideoState').style.display = 'flex';
        document.getElementById('startSharingBtn').style.display = 'inline-flex';
        document.getElementById('stopSharingBtn').style.display = 'none';
        
        this.isScreenSharing = false;
        
        this.peers.forEach((pc, userId) => {
            pc.close();
        });
        this.peers.clear();
        
        Utils.showToast('Screen sharing stopped', 'info');
    }
    
    async createPeerConnection(userId) {
        const pc = new RTCPeerConnection({
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' }
            ]
        });
        
        if (this.localStream) {
            this.localStream.getTracks().forEach(track => {
                pc.addTrack(track, this.localStream);
            });
        }
        
        pc.onicecandidate = (event) => {
            if (event.candidate) {
                this.ws.send({
                    type: 'webrtc-ice',
                    candidate: event.candidate,
                    targetUserId: userId,
                    roomCode: this.roomCode
                });
            }
        };
        
        pc.ontrack = (event) => {
            if (this.role === 'guest') {
                const screenView = document.getElementById('screenView');
                screenView.srcObject = event.streams[0];
                document.getElementById('noVideoState').style.display = 'none';
                document.getElementById('videoControls').style.display = 'flex';
            }
        };
        
        this.peers.set(userId, pc);
        
        if (this.role === 'host') {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            
            this.ws.send({
                type: 'webrtc-offer',
                offer: offer,
                targetUserId: userId,
                roomCode: this.roomCode
            });
        }
        
        return pc;
    }
    
    async handleWebRTCOffer(data) {
        const pc = await this.createPeerConnection(data.fromUserId);
        await pc.setRemoteDescription(data.offer);
        
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        
        this.ws.send({
            type: 'webrtc-answer',
            answer: answer,
            targetUserId: data.fromUserId,
            roomCode: this.roomCode
        });
    }
    
    async handleWebRTCAnswer(data) {
        const pc = this.peers.get(data.fromUserId);
        if (pc) {
            await pc.setRemoteDescription(data.answer);
        }
    }
    
    async handleWebRTCIce(data) {
        const pc = this.peers.get(data.fromUserId);
        if (pc) {
            await pc.addIceCandidate(data.candidate);
        }
    }
    
    // Chat functionality
    sendMessage() {
        const input = document.getElementById('chatInput');
        const message = input.value.trim();
        
        if (!message) return;
        
        const chatData = {
            type: 'chat-message',
            roomCode: this.roomCode,
            userId: this.userId,
            userName: this.userName,
            message: message,
            timestamp: new Date().toISOString()
        };
        
        this.ws.send(chatData);
        input.value = '';
        
        document.getElementById('emojiPicker').style.display = 'none';
    }
    
    onChatMessage(data) {
        this.displayChatMessage(data);
    }
    
    displayChatMessage(data, animate = true) {
        const messagesContainer = document.getElementById('chatMessages');
        
        const messageElement = document.createElement('div');
        messageElement.className = 'chat-message';
        if (animate) messageElement.style.animationDelay = '0s';
        
        const isOwnMessage = data.userId === this.userId;
        const participant = this.participants.get(data.userId);
        const isHost = participant?.isHost || false;
        
        const time = new Date(data.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
        });
        
        messageElement.innerHTML = `
            <div class="message-header">
                <span class="message-sender ${isHost ? 'host' : ''}">${isOwnMessage ? 'You' : data.userName}</span>
                <span class="message-time">${time}</span>
            </div>
            <div class="message-content">${this.formatMessageContent(data.message)}</div>
        `;
        
        messagesContainer.appendChild(messageElement);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
        
        this.chatMessages.push(data);
        
        if (this.chatMessages.length > 100) {
            this.chatMessages.shift();
            messagesContainer.removeChild(messagesContainer.firstChild);
        }
    }
    
    formatMessageContent(message) {
        return message
            .replace(/:\)/g, '😊')
            .replace(/:\(/g, '😢')
            .replace(/:D/g, '😃')
            .replace(/<3/g, '❤️')
            .replace(/:\*/g, '😘')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }
    
    toggleEmojiPicker() {
        const picker = document.getElementById('emojiPicker');
        picker.style.display = picker.style.display === 'none' ? 'block' : 'none';
    }
    
    insertEmoji(emoji) {
        const input = document.getElementById('chatInput');
        input.value += emoji;
        input.focus();
        document.getElementById('emojiPicker').style.display = 'none';
    }
    
    clearChat() {
        const messagesContainer = document.getElementById('chatMessages');
        const systemMessages = messagesContainer.querySelectorAll('.system-message');
        messagesContainer.innerHTML = '';
        systemMessages.forEach(msg => messagesContainer.appendChild(msg));
        
        this.chatMessages = [];
        Utils.showToast('Chat cleared', 'info');
    }
    
    // Room management
    showInviteModal() {
        document.getElementById('shareRoomCode').value = this.roomCode;
        document.getElementById('shareRoomLink').value = Utils.getRoomUrl(this.roomCode);
        Utils.showModal('inviteModal');
    }
    
    showLeaveModal() {
        Utils.showModal('leaveModal');
    }
    
    async copyRoomCode() {
        const success = await Utils.copyToClipboard(this.roomCode);
        if (success) {
            Utils.showToast('Room code copied!', 'success');
        } else {
            Utils.showToast('Failed to copy room code', 'error');
        }
    }
    
    async copyRoomLink() {
        const roomUrl = Utils.getRoomUrl(this.roomCode);
        const success = await Utils.copyToClipboard(roomUrl);
        if (success) {
            Utils.showToast('Room link copied!', 'success');
        } else {
            Utils.showToast('Failed to copy room link', 'error');
        }
    }
    
    shareOnWhatsApp() {
        const message = `Join my movie room on CineSync! Room code: ${this.roomCode}`;
        const url = Utils.getRoomUrl(this.roomCode);
        Utils.shareOnWhatsApp(message, url);
    }
    
    shareOnTelegram() {
        const message = `Join my movie room on CineSync! Room code: ${this.roomCode}`;
        const url = Utils.getRoomUrl(this.roomCode);
        Utils.shareOnTelegram(message, url);
    }
    
    shareViaEmail() {
        const subject = 'Join my CineSync movie room!';
        const message = `Hi! I've created a movie room on CineSync. Join me using room code: ${this.roomCode}`;
        const url = Utils.getRoomUrl(this.roomCode);
        Utils.shareViaEmail(subject, message, url);
    }
    
    leaveRoom() {
        this.cleanup();
        window.location.href = 'index.html';
    }
    
    onRoomClosed(data) {
        Utils.showToast('Room has been closed by the host', 'info');
        setTimeout(() => window.location.href = 'index.html', 2000);
    }
    
    // Utility functions
    updateConnectionStatus(status) {
        const statusElement = document.getElementById('connectionStatus');
        const statusDot = statusElement.querySelector('.status-dot');
        const statusText = statusElement.querySelector('span');
        
        if (status === 'connected') {
            statusElement.classList.add('connected');
            statusText.textContent = 'Connected';
        } else {
            statusElement.classList.remove('connected');
            statusText.textContent = 'Disconnected';
        }
    }
    
    toggleMute() {
        const muteBtn = document.getElementById('muteBtn');
        const icon = muteBtn.querySelector('i');
        
        if (icon.classList.contains('fa-microphone')) {
            icon.classList.replace('fa-microphone', 'fa-microphone-slash');
            Utils.showToast('Microphone muted', 'info');
        } else {
            icon.classList.replace('fa-microphone-slash', 'fa-microphone');
            Utils.showToast('Microphone unmuted', 'info');
        }
    }
    
    toggleFullscreen() {
        const videoContainer = document.querySelector('.video-container');
        
        if (!document.fullscreenElement) {
            videoContainer.requestFullscreen?.() ||
            videoContainer.webkitRequestFullscreen?.() ||
            videoContainer.msRequestFullscreen?.();
        } else {
            document.exitFullscreen?.() ||
            document.webkitExitFullscreen?.() ||
            document.msExitFullscreen?.();
        }
    }
    
    setVolume(value) {
        const screenView = document.getElementById('screenView');
        if (screenView) {
            screenView.volume = value / 100;
        }
    }
    
    cleanup() {
        // Stop camera
        if (this.localCameraStream) {
            this.localCameraStream.getTracks().forEach(track => track.stop());
        }
        
        // Stop screen sharing
        if (this.localStream) {
            this.localStream.getTracks().forEach(track => track.stop());
        }
        
        // Close all connections
        this.peers.forEach(pc => pc.close());
        this.cameraPeers.forEach(pc => pc.close());
        
        this.peers.clear();
        this.cameraPeers.clear();
        this.cameraFeeds.clear();
        
        // Close WebSocket
        if (this.ws) {
            this.ws.send({
                type: 'leave-room',
                roomCode: this.roomCode,
                userId: this.userId
            });
            this.ws.disconnect();
        }

         // 🗑️ NEW: Clean up Firebase room entry if the host is leaving
    if (this.role === 'host' && Utils.isFirebaseReady()) {
        Utils.removeRoomFromFirebase(this.roomCode)
            .then(() => console.log(`Room ${this.roomCode} removed from Firebase.`))
            .catch(err => console.error(`Failed to remove room from Firebase: ${err}`));
    }

    
    }
}



// Initialize room when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new MovieRoom();
});

