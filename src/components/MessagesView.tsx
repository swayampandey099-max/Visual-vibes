import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  MessageCircle,
  Search,
  Send,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  deleteDirectMessage,
  getDirectConversationId,
  listPublicProfiles,
  markConversationRead,
  sendDirectMessage,
  subscribeConversationMessages,
} from '../lib/firestoreService';
import type {
  DirectConversationItem,
  DirectMessageItem,
  PublicProfileItem,
  UserProfile,
} from '../types/models';
import { useToast } from './ToastProvider';

interface MessagesViewProps {
  profile: UserProfile;
  conversations: DirectConversationItem[];
  initialRecipient?: PublicProfileItem | null;
  onClearInitialRecipient?: () => void;
  onMobileChatOpenChange?: (isOpen: boolean) => void;
}

function getOtherParticipant(
  conv: DirectConversationItem,
  currentUid: string
): PublicProfileItem {
  const isUserA = conv.userAId === currentUid;
  return isUserA
    ? {
        uid: conv.userBId,
        displayName: conv.userBDisplayName,
        handle: conv.userBHandle,
        photoURL: conv.userBPhotoURL,
      }
    : {
        uid: conv.userAId,
        displayName: conv.userADisplayName,
        handle: conv.userAHandle,
        photoURL: conv.userAPhotoURL,
      };
}

function getUnreadCount(conv: DirectConversationItem, currentUid: string): number {
  return conv.userAId === currentUid ? conv.userAUnreadCount || 0 : conv.userBUnreadCount || 0;
}

function formatMessageTime(ms?: number): string {
  if (!ms) return '';
  const date = new Date(ms);
  const diffDays = Math.floor((Date.now() - ms) / 86_400_000);
  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function UserAvatar({
  name,
  photoURL,
  size = 'md',
}: {
  name: string;
  photoURL?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dim = size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-11 w-11 text-sm' : 'h-10 w-10 text-xs';
  if (photoURL) {
    return (
      <img
        src={photoURL}
        alt={name}
        referrerPolicy="no-referrer"
        className={`${dim} rounded-full object-cover shrink-0 border border-[#E4E7EC] dark:border-[#232D45]`}
      />
    );
  }
  return (
    <div
      className={`${dim} rounded-full shrink-0 bg-[#0891B2]/15 text-[#0891B2] dark:text-[#22D3EE] font-semibold flex items-center justify-center border border-[#0891B2]/20`}
    >
      {(name || 'C').charAt(0).toUpperCase()}
    </div>
  );
}

export function MessagesView({
  profile,
  conversations,
  initialRecipient,
  onClearInitialRecipient,
  onMobileChatOpenChange,
}: MessagesViewProps) {
  const { notify } = useToast();
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'people'>('chats');
  const [searchQuery, setSearchQuery] = useState('');
  const [people, setPeople] = useState<PublicProfileItem[]>([]);
  const [loadingPeople, setLoadingPeople] = useState(false);

  const [selectedRecipient, setSelectedRecipient] = useState<PublicProfileItem | null>(null);
  const [messages, setMessages] = useState<DirectMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Sync mobile bottom nav visibility when inside an active conversation
  useEffect(() => {
    onMobileChatOpenChange?.(Boolean(selectedRecipient));
    return () => {
      onMobileChatOpenChange?.(false);
    };
  }, [selectedRecipient, onMobileChatOpenChange]);

  // Open chat directly if navigated from a Feed post "Message" button
  useEffect(() => {
    if (initialRecipient && initialRecipient.uid !== profile.uid) {
      setSelectedRecipient(initialRecipient);
      setSidebarTab('chats');
      onClearInitialRecipient?.();
    }
  }, [initialRecipient, profile.uid, onClearInitialRecipient]);

  // Load directory of Visual Vibes creators
  useEffect(() => {
    let active = true;
    setLoadingPeople(true);
    listPublicProfiles(80)
      .then((list) => {
        if (active) setPeople(list.filter((u) => u.uid !== profile.uid));
      })
      .catch(() => {
        if (active) notify('Could not load creator directory', 'error');
      })
      .finally(() => {
        if (active) setLoadingPeople(false);
      });
    return () => {
      active = false;
    };
  }, [profile.uid, notify]);

  const activeConversationId = useMemo(
    () =>
      selectedRecipient
        ? getDirectConversationId(profile.uid, selectedRecipient.uid)
        : null,
    [profile.uid, selectedRecipient]
  );

  const activeConversation = useMemo(
    () =>
      activeConversationId
        ? conversations.find((c) => c.id === activeConversationId) ?? null
        : null,
    [activeConversationId, conversations]
  );

  // Live subscription to messages for the active thread
  useEffect(() => {
    if (!activeConversationId || !activeConversation) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }
    setLoadingMessages(true);
    const unsub = subscribeConversationMessages(
      activeConversationId,
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
      },
      () => {
        setLoadingMessages(false);
      }
    );
    return unsub;
  }, [activeConversationId, Boolean(activeConversation)]);

  // Mark conversation as read when open and new unread messages arrive
  useEffect(() => {
    if (!activeConversation) return;
    const unread = getUnreadCount(activeConversation, profile.uid);
    if (unread > 0) {
      void markConversationRead(activeConversation, profile.uid);
    }
  }, [activeConversation, profile.uid]);

  // Auto-scroll to newest message
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeConversationId]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => {
      const other = getOtherParticipant(c, profile.uid);
      return (
        other.displayName.toLowerCase().includes(q) ||
        (other.handle || '').toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [conversations, profile.uid, searchQuery]);

  const filteredPeople = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return people;
    return people.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        (p.handle || '').toLowerCase().includes(q)
    );
  }, [people, searchQuery]);

  async function handleSend(e?: FormEvent) {
    e?.preventDefault();
    if (!selectedRecipient || !draft.trim() || sending) return;
    const text = draft;
    setDraft('');
    setSending(true);
    try {
      await sendDirectMessage({
        sender: profile,
        recipient: selectedRecipient,
        body: text,
        existingConversation: activeConversation,
      });
      inputRef.current?.focus();
    } catch (err) {
      setDraft(text);
      notify('Message could not be sent', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  async function handleDeleteMsg(msgId: string) {
    if (!activeConversationId) return;
    try {
      await deleteDirectMessage(activeConversationId, msgId);
      notify('Message removed', 'info');
    } catch {
      notify('Could not delete message', 'error');
    }
  }

  const totalUnread = conversations.reduce(
    (sum, c) => sum + getUnreadCount(c, profile.uid),
    0
  );

  return (
    <div
      className={`rounded-2xl border border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] overflow-hidden flex ${
        selectedRecipient
          ? 'h-[calc(100dvh-5.5rem)] lg:h-[calc(100vh-8rem)]'
          : 'h-[calc(100dvh-9.5rem)] lg:h-[calc(100vh-8rem)]'
      }`}
    >
      {/* Left Pane: Inbox & People Directory */}
      <aside
        className={`w-full md:w-80 lg:w-96 shrink-0 border-r border-[#E4E7EC] dark:border-[#232D45] flex flex-col ${
          selectedRecipient ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-[#E4E7EC] dark:border-[#232D45] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[#14171F] dark:text-[#EDF0F5]">
                Messages
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {totalUnread > 0 ? `${totalUnread} unread` : 'Direct creator conversations'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSidebarTab((t) => (t === 'chats' ? 'people' : 'chats'))}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E4E7EC] dark:border-[#232D45] hover:bg-slate-50 dark:hover:bg-[#171E30] transition-colors min-h-[36px]"
            >
              {sidebarTab === 'chats' ? (
                <>
                  <UserPlus className="h-3.5 w-3.5 text-[#0891B2] dark:text-[#22D3EE]" />
                  <span>New</span>
                </>
              ) : (
                <>
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Chats</span>
                </>
              )}
            </button>
          </div>

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={sidebarTab === 'chats' ? 'Search conversations...' : 'Find people by name or handle...'}
              className="w-full pl-9 pr-3 py-2.5 text-base sm:text-sm rounded-lg border border-[#E4E7EC] dark:border-[#232D45] bg-[#F6F7F9] dark:bg-[#0B0E17] text-[#14171F] dark:text-[#EDF0F5] placeholder:text-slate-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F6F7F9] dark:bg-[#0B0E17]">
            <button
              type="button"
              onClick={() => setSidebarTab('chats')}
              className={`py-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
                sidebarTab === 'chats'
                  ? 'bg-white dark:bg-[#171E30] text-[#14171F] dark:text-[#EDF0F5] shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Chats</span>
              {totalUnread > 0 && (
                <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#D96B0F] text-white tabular-nums">
                  {totalUnread}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab('people')}
              className={`py-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
                sidebarTab === 'people'
                  ? 'bg-white dark:bg-[#171E30] text-[#14171F] dark:text-[#EDF0F5] shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>People ({people.length})</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#E4E7EC]/70 dark:divide-[#1B2336]">
          {sidebarTab === 'chats' ? (
            filteredConversations.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <MessageCircle className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[#14171F] dark:text-[#EDF0F5]">
                    No conversations yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Switch to People to connect and start chatting.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarTab('people')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#D96B0F] hover:bg-[#BE5B09] rounded-lg transition-colors"
                >
                  Browse People
                </button>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const other = getOtherParticipant(conv, profile.uid);
                const unread = getUnreadCount(conv, profile.uid);
                const active = selectedRecipient?.uid === other.uid;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedRecipient(other)}
                    className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors min-h-[68px] ${
                      active
                        ? 'bg-[#0891B2]/10'
                        : 'hover:bg-slate-50 dark:hover:bg-[#171E30]/60'
                    }`}
                  >
                    <UserAvatar name={other.displayName} photoURL={other.photoURL} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-sm truncate ${
                            unread > 0
                              ? 'font-semibold text-[#14171F] dark:text-white'
                              : 'font-medium text-[#14171F] dark:text-[#EDF0F5]'
                          }`}
                        >
                          {other.displayName}
                        </p>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                          {formatMessageTime(conv.lastMessageAt?.toMillis())}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p
                          className={`text-xs truncate ${
                            unread > 0
                              ? 'text-[#14171F] dark:text-slate-200 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {conv.lastMessageSenderId === profile.uid ? 'You: ' : ''}
                          {conv.lastMessageText}
                        </p>
                        {unread > 0 && (
                          <span className="h-5 min-w-5 px-1.5 rounded-full bg-[#D96B0F] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums shrink-0">
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )
          ) : loadingPeople ? (
            <div className="p-4 space-y-3">
              {[1, 2, 3].map((k) => (
                <div
                  key={k}
                  className="h-14 rounded-lg bg-slate-100 dark:bg-[#171E30] animate-pulse"
                />
              ))}
            </div>
          ) : filteredPeople.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <Users className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-medium text-[#14171F] dark:text-[#EDF0F5]">
                No creators found
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Invite others to join Visual Vibes — once they sign in, they appear here automatically.
              </p>
            </div>
          ) : (
            filteredPeople.map((person) => {
              const active = selectedRecipient?.uid === person.uid;
              return (
                <button
                  key={person.uid}
                  type="button"
                  onClick={() => setSelectedRecipient(person)}
                  className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors min-h-[64px] ${
                    active
                      ? 'bg-[#0891B2]/10'
                      : 'hover:bg-slate-50 dark:hover:bg-[#171E30]/60'
                  }`}
                >
                  <UserAvatar name={person.displayName} photoURL={person.photoURL} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#14171F] dark:text-[#EDF0F5] truncate">
                      {person.displayName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                      @{person.handle || 'creator'}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-[#0891B2] dark:text-[#22D3EE] shrink-0">
                    Message
                  </span>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Pane: Active DM Thread */}
      <section
        className={`flex-1 min-w-0 flex flex-col bg-[#F6F7F9]/50 dark:bg-[#0B0E17]/40 ${
          selectedRecipient ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!selectedRecipient ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <div className="h-12 w-12 rounded-2xl bg-[#0891B2]/10 text-[#0891B2] dark:text-[#22D3EE] flex items-center justify-center">
              <MessageCircle className="h-6 w-6" />
            </div>
            <h2 className="text-base font-semibold text-[#14171F] dark:text-[#EDF0F5]">
              Connect &amp; message securely
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
              Select a conversation or discover creators in the People tab to start a private real-time direct message. Email addresses stay hidden.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <header className="px-3 sm:px-5 h-16 shrink-0 border-b border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedRecipient(null)}
                aria-label="Back to conversations"
                className="md:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#171E30] min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <UserAvatar
                name={selectedRecipient.displayName}
                photoURL={selectedRecipient.photoURL}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#14171F] dark:text-[#EDF0F5] truncate">
                  {selectedRecipient.displayName}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  @{selectedRecipient.handle || 'creator'}
                </p>
              </div>
            </header>

            {/* Message List */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
              {loadingMessages ? (
                <div className="space-y-3">
                  <div className="h-10 w-2/3 rounded-xl bg-slate-200/70 dark:bg-[#171E30] animate-pulse" />
                  <div className="h-10 w-1/2 ml-auto rounded-xl bg-[#0891B2]/20 animate-pulse" />
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-2">
                  <UserAvatar
                    name={selectedRecipient.displayName}
                    photoURL={selectedRecipient.photoURL}
                    size="lg"
                  />
                  <p className="text-sm font-semibold text-[#14171F] dark:text-[#EDF0F5]">
                    Say hello to {selectedRecipient.displayName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                    Messages sync instantly across web and mobile. Only you and {selectedRecipient.displayName} can read this thread.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const mine = msg.senderId === profile.uid;
                  return (
                    <div
                      key={msg.id}
                      className={`group flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
                    >
                      {mine && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMsg(msg.id)}
                          aria-label="Delete message"
                          title="Delete message"
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 text-slate-400 hover:text-rose-500 transition-opacity"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <div
                        className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words ${
                          mine
                            ? 'bg-[#0891B2] text-white rounded-br-sm'
                            : 'bg-white dark:bg-[#171E30] text-[#14171F] dark:text-[#EDF0F5] border border-[#E4E7EC] dark:border-[#232D45] rounded-bl-sm'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{msg.body}</p>
                        <p
                          className={`font-mono text-[10px] mt-1 tabular-nums ${
                            mine ? 'text-white/75 text-right' : 'text-slate-400'
                          }`}
                        >
                          {formatMessageTime(msg.createdAt?.toMillis()) || 'Sending...'}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={endRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSend}
              className="p-3 sm:p-4 border-t border-[#E4E7EC] dark:border-[#232D45] bg-white dark:bg-[#111624] flex items-end gap-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                maxLength={2000}
                placeholder={`Message ${selectedRecipient.displayName}...`}
                className="flex-1 resize-none max-h-32 rounded-xl border border-[#E4E7EC] dark:border-[#232D45] bg-[#F6F7F9] dark:bg-[#0B0E17] px-3.5 py-2.5 text-base sm:text-sm text-[#14171F] dark:text-[#EDF0F5] placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending}
                aria-label="Send message"
                className="h-11 w-11 shrink-0 rounded-xl bg-[#D96B0F] hover:bg-[#BE5B09] disabled:opacity-45 text-white flex items-center justify-center transition-colors"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
