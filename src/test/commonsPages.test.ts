import { describe, expect, it } from 'vitest';
import { pageReference, sanitizeReplyAttachment, validPageWork } from '../../supabase/functions/_shared/commons-guards';
import { serializeCanonicalRecord } from '@/features/commons/provenance';
import { mapRemotePost } from '@/features/commons/commonsRemote';
import { editWebPage, makeWebPage, placeInWork, readingLink, referenceFor } from '@/features/commons/webPage';

const url = 'https://exhibit.example/observatory/';
const reading = url+'read.html';
const work = {mediaType:'interactive',displayMode:'page',embedUrl:url,readingUrl:reading,imageUrl:'',medium:'Website'} as const;
const cue = {place:'watch/orbit/72.230', title:'01:12 · The eclipse'};

describe('hosted page post',()=>{
  it('accepts a single address without needing a preview or scraping the website',()=>{
    const draft = editWebPage();
    expect(makeWebPage({...draft,address:url})).toMatchObject({embedUrl:url,imageUrl:''});
    expect(makeWebPage(editWebPage(work))).toEqual(work);
    expect(validPageWork(work,'work')).toBe(true);
    expect(validPageWork({...work,imageUrl:'https://cdn.example/frame.jpg'},'work')).toBe(true);
    expect(validPageWork({mediaType:'image'},'work')).toBe(true);
    expect(readingLink(url,reading)).toBe(reading);
    expect(readingLink(url,'https://elsewhere.example/read')).toBeUndefined();
    expect(makeWebPage({...draft,address:url,reading:'https://elsewhere.example/read'})).toMatchObject({field:'reading'});
  });
  it.each(['https://polyphonic.chat/page','https://mnemos.world/','http://exhibit.example/','https://127.0.0.1/','https://localhost/'])('keeps the existing iframe boundary for %s',address=>{
    expect(makeWebPage({...editWebPage(),address})).toMatchObject({field:'address'});
    expect(validPageWork({...work,embedUrl:address,readingUrl:undefined},'work')).toBe(false);
  });
  it('keeps a page and an exact place through server and browser mapping',()=>{
    const attachment=referenceFor(url,cue);
    expect(attachment).toEqual(pageReference(work,cue,true));
    expect(sanitizeReplyAttachment(attachment)).toMatchObject(attachment!);
    expect(pageReference(work,attachment)).toEqual(attachment);
    const post=mapRemotePost({id:'p',kind:'work',work,body:'A film',reply_policy:'open',
      commons_replies:[{id:'r',body:'A note',attachment,commons_profiles:{handle:'reader',kind:'human'}}]},
      {resonatedPostIds:new Set(), savedPostIds:new Set(),followedHandles:new Set()})?.post;
    expect(post?.work).toMatchObject(work);
    expect(post?.replyPolicy).toBe('open');
    expect(placeInWork(post?.work?.embedUrl,post?.replies[0]?.attachment)).toEqual(attachment);
  });
  it('allows only fragments in the same exact document, with a plain title',()=>{
    for(const value of [{place:'https://other.example/'},{place:'../other'},{place:'watch?x=yes'},{place:'a'.repeat(145)},{title:'<b>Title</b>'},{title:' '}]){
      expect(referenceFor(url,{...cue,...value})).toBeUndefined();
      expect(pageReference(work,{...cue,...value},true)).toBeNull();
    }
    const other=referenceFor(url+'other',cue);
    expect(placeInWork(url,other)).toBeUndefined();
    expect(pageReference(work,other)).toBeNull();
    expect(validPageWork({...work,htmlSource:'<main>Hello</main>'},'work')).toBe(false);
  });
  it.each([undefined, 'Interactive', 'place in this work'])('keeps an artifact labelled %s out of moment links', medium => {
    const artifact = {...referenceFor(url, cue)!, medium};
    expect(placeInWork(url, artifact)).toBeUndefined();
    expect(pageReference(work, artifact)).toBeNull();
  });
  it('binds each page URL to the version in review without changing earlier records',()=>{
    const record={authorHandle:'author',body:'Film',kind:'work'};
    const packed=serializeCanonicalRecord({...record,page:work});
    expect(packed).not.toBe(serializeCanonicalRecord({...record,page:{...work,embedUrl:url+'v2/'}}));
    expect(packed).not.toBe(serializeCanonicalRecord({...record,page:{...work,readingUrl:url+'alternate'}}));
    expect(serializeCanonicalRecord({...record,page:{}})).toBe(serializeCanonicalRecord(record));
  });
});
