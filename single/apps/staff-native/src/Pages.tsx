import { Text } from './locale';
import React from 'react';
import { FlatList, RefreshControl, ScrollView, View, type ViewStyle } from 'react-native';
import { useWork, s } from './ui';
import { useLanguage } from './locale';

const layout: ViewStyle = {
  paddingHorizontal: 14,
  paddingTop: 19,
  width: '100%',
  alignSelf: 'center',
  maxWidth: 1190,
  gap: 13,
  paddingBottom: 16,
};
function Intro() {
  const { notice, dismiss, title } = useWork();
  return notice || title ? (
    <View style={s.col}>
      {notice ? (
        <Text
          accessibilityRole="button"
          onPress={dismiss}
          style={[s.text, s.card, { padding: 12 }]}
        >
          {notice} ×
        </Text>
      ) : null}
      {title ? <Text style={s.title}>{title}</Text> : null}
    </View>
  ) : null;
}
export function Page({ children }: { children: React.ReactNode }) {
  const { refresh } = useWork();
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} />}
      contentContainerStyle={layout}
    >
      <Intro />
      {children}
    </ScrollView>
  );
}
export function Rows({
  data,
  header,
  render,
  columns = 1,
}: {
  data: any[];
  header: React.ReactNode;
  render: (item: any) => React.ReactElement;
  columns?: number;
}) {
  const { refresh } = useWork();
  const { locale } = useLanguage();
  return (
    <FlatList
      key={columns}
      data={data}
      numColumns={columns}
      keyExtractor={(row) => row.id}
      contentContainerStyle={layout}
      keyboardShouldPersistTaps="handled"
      columnWrapperStyle={columns > 1 ? { gap: 10 } : undefined}
      refreshing={false}
      onRefresh={refresh}
      initialNumToRender={6}
      maxToRenderPerBatch={6}
      windowSize={5}
      ListHeaderComponent={
        <View style={s.col}>
          <Intro />
          {header}
        </View>
      }
      renderItem={({ item }) => (
        <View
          style={{
            width: columns === 1 ? '100%' : columns === 2 ? '48.3%' : '32%',
            direction: locale === 'ar' ? 'rtl' : 'ltr',
          }}
        >
          {render(item)}
        </View>
      )}
    />
  );
}
