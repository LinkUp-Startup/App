import { useI18n } from '@/i18n';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { ApiError } from '@/api/client';
import { searchUsers, sendFriendRequest } from '@/api/friends';
import { Avatar } from '@/components/avatar';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorNote } from '@/components/error-note';
import { FormField } from '@/components/form/form-field';
import { TextField } from '@/components/form/text-field';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { describeFriendError, FriendSearchMinLength } from '@/features/friends/errors';
import { announce } from '@/hooks/use-announce';
import type { FriendRelation, UserSearchResult } from '@/types/api';

const RelationLabels: Record<Exclude<FriendRelation, 'none'>, string> = {
  requestSent: 'friends.sent',
  requestReceived: 'friends.pending',
  friends: 'account.friends',
};

/* Find other users by display name and send them a friend request */
export default function AddFriendsScreen() {
  const i18n = useI18n();
  const { accessToken } = useAuth();
  const [query, setQuery] = useState('');
  const [searchedFor, setSearchedFor] = useState('');
  const [results, setResults] = useState<UserSearchResult[]>();
  const [searching, setSearching] = useState(false);
  const [sendingTo, setSendingTo] = useState<string>();
  const [error, setError] = useState<string>();
  const currentSearch = useRef<AbortController | null>(null);

  const text = query.trim();
  const canSearch = text.length >= FriendSearchMinLength && !searching;

  async function runSearch(value: string) {
    if (!accessToken) return;
    // A newer search replaces an older one, so a slow response never overwrites newer results
    currentSearch.current?.abort();
    const controller = new AbortController();
    currentSearch.current = controller;

    setSearching(true);
    setError(undefined);
    try {
      const { users } = await searchUsers(accessToken, value, controller.signal);
      setResults(users);
      setSearchedFor(value);
      // The list appears under the button with nothing to focus: say how many there are.
      announce(
        users.length === 0
          ? i18n.t('friends.none', { value })
          : i18n.t('friends.found', { count: users.length }),
      );
    } catch (caught) {
      if (!controller.signal.aborted) setError(describeFriendError(caught));
    } finally {
      if (currentSearch.current === controller) setSearching(false);
    }
  }

  async function sendRequest(user: UserSearchResult) {
    if (!accessToken) return;
    setSendingTo(user.id);
    setError(undefined);
    try {
      await sendFriendRequest(accessToken, user.id);
      setResults((current) =>
        current?.map((u) => (u.id === user.id ? { ...u, relation: 'requestSent' } : u)),
      );
      // The button the person pressed turns into text, so focus is lost: say it worked.
      announce(i18n.t('friends.requestSent', { name: user.displayName }));
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        // Already friends, or they asked you at the same time: search again to show the real state
        await runSearch(searchedFor);
      } else {
        setError(describeFriendError(caught));
      }
    } finally {
      setSendingTo(undefined);
    }
  }

  if (!accessToken) {
    return (
      <Screen edges={['bottom']} gap={Spacing.four}>
        <Card style={styles.message}>
          <Icon name="lock-closed-outline" size={22} color="highlight" />
          <ThemedText themeColor="textSecondary" style={styles.name}>
            {i18n.t('friends.login')}
          </ThemedText>
        </Card>
        <Button
          title={i18n.t('account.login')}
          icon="log-in-outline"
          onPress={() => router.push('/login')}
        />
      </Screen>
    );
  }

  return (
    <Screen edges={['bottom']} gap={Spacing.three}>
      <Card style={styles.search}>
        <FormField
          label={i18n.t('friends.searchName')}
          hint={i18n.t('friends.minimum', { value: FriendSearchMinLength })}>
          <TextField
            value={query}
            onChangeText={setQuery}
            placeholder={i18n.t('friends.example')}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => canSearch && runSearch(text)}
            accessibilityLabel={i18n.t('friends.searchName')}
          />
        </FormField>
        <Button
          title={searching ? i18n.t('friends.searching') : i18n.t('friends.search')}
          icon="search-outline"
          disabled={!canSearch}
          onPress={() => runSearch(text)}
        />
      </Card>

      {error && <ErrorNote>{error}</ErrorNote>}

      {results?.length === 0 && (
        <Card style={styles.message}>
          <Icon name="search-outline" size={22} color="textSecondary" />
          <ThemedText type="small" themeColor="textSecondary" style={styles.name}>
            {i18n.t('friends.none', { value: searchedFor })}
          </ThemedText>
        </Card>
      )}
      {results?.map((user) => (
        <UserRow
          key={user.id}
          user={user}
          sending={sendingTo === user.id}
          onAdd={() => sendRequest(user)}
        />
      ))}
    </Screen>
  );
}

type UserRowProps = {
  user: UserSearchResult;
  sending: boolean;
  onAdd: () => void;
};

function UserRow({ user, sending, onAdd }: UserRowProps) {
  const i18n = useI18n();
  return (
    <Card style={styles.row}>
      <Avatar name={user.displayName} />
      <ThemedText type="smallBold" style={styles.name}>
        {user.displayName}
      </ThemedText>
      {user.relation === 'none' ? (
        <Button
          title={sending ? i18n.t('friends.sending') : i18n.t('friends.addFriend')}
          icon="person-add-outline"
          accessibilityLabel={i18n.t('friends.addNamed', { name: user.displayName })}
          disabled={sending}
          onPress={onAdd}
        />
      ) : (
        <ThemedText type="caption" themeColor="textSecondary">
          {i18n.t(RelationLabels[user.relation])}
        </ThemedText>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  search: {
    gap: Spacing.three,
  },
  message: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
  },
  // The button drops under the name when the larger text leaves no room beside it, instead of squeezing the name.
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  name: {
    flex: 1,
    minWidth: 120,
  },
});
